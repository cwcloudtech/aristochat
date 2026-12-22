#!/bin/sh
set -e

# Optional basic auth on every page: ARISTOCHAT_AUTHS='[{"username":"foo","password":"bar"}]'.
# An invalid value stops the container rather than serving the pages unprotected.
setup_auths() {
    conf_dir=/etc/nginx/aristochat
    htpasswd="${conf_dir}/htpasswd"
    mkdir -p "$conf_dir"
    rm -f "${conf_dir}/auth.conf" "$htpasswd"
    [ -n "$(printf '%s' "$ARISTOCHAT_AUTHS" | tr -d '[:space:]')" ] || return 0

    if ! printf '%s' "$ARISTOCHAT_AUTHS" | jq -e -s '
        length == 1 and (.[0] | type == "array" and all(.[]; type == "object"
            and (.username | type == "string" and test("^[^:[:cntrl:]]+$"))
            and (.password | type == "string" and test("^[^[:cntrl:]]+$")))
            and (map(.username) | length == (unique | length)))' > /dev/null 2>&1
    then
        echo "ARISTOCHAT_AUTHS must be a JSON array of {\"username\": \"...\", \"password\": \"...\"}: no empty value, no duplicated username, no \":\" in a username" >&2
        exit 1
    fi

    count=$(printf '%s' "$ARISTOCHAT_AUTHS" | jq length)
    [ "$count" -gt 0 ] || return 0

    : > "$htpasswd"
    chown root:nginx "$htpasswd"
    chmod 640 "$htpasswd"
    i=0
    while [ "$i" -lt "$count" ]; do
        username=$(printf '%s' "$ARISTOCHAT_AUTHS" | jq -r ".[$i].username")
        hash=$(printf '%s' "$ARISTOCHAT_AUTHS" | jq -r ".[$i].password" | mkpasswd -m sha512 -P 0)
        printf '%s:%s\n' "$username" "$hash" >> "$htpasswd"
        i=$((i + 1))
    done
    printf 'auth_basic "aristochat";\nauth_basic_user_file %s;\n' "$htpasswd" > "${conf_dir}/auth.conf"
    echo "basic auth enabled: ${count} account(s)"
}

# Agents with "tls_ignore": true: a browser cannot ignore an invalid certificate, so nginx relays them on
# /agents/<index> without checking it. Their headers and credentials stay in the nginx configuration: they are
# taken out of AGENTS_ENDPOINTS, which ends up in the page.
setup_tls_ignore() {
    relays=/etc/nginx/aristochat/agents.conf
    vars=/etc/nginx/conf.d/aristochat-vars.conf
    rm -f "$relays" "$vars"

    # same formats as the page: JSON, JSON with escaped double quotes, or with single quotes
    agents=$(printf '%s' "$AGENTS_ENDPOINTS" | jq -c -R -s '
        . as $raw | [($raw | fromjson?), ("\"" + $raw + "\"" | fromjson? | fromjson?), ($raw | gsub("\u0027"; "\"") | fromjson?)]
        | map(if type == "string" then fromjson? else . end) | map(select(type == "array")) | .[0] // []')
    ignored='(type == "object" and (.tls_ignore == true or .tls_ignore == "true"))'
    printf '%s' "$agents" | jq -e "any(.[]; $ignored)" > /dev/null || return 0

    if ! printf '%s' "$agents" | jq -e "all(.[] | select($ignored);"'
        (.url | type == "string" and test("^https?://[A-Za-z0-9._:\\[\\]-]+(/|$)"))
        and ((.headers // {}) | type == "object" and all(to_entries[];
            (.key | test("^[A-Za-z0-9-]+$")) and (.value | type == "string" and (test("[[:cntrl:]]") | not)))))' > /dev/null
    then
        echo "AGENTS_ENDPOINTS: an agent with tls_ignore needs an http(s) url, and headers with valid names and string values" >&2
        exit 1
    fi

    resolvers=$(awk '$1 == "nameserver" { print ($2 ~ /:/ ? "[" $2 "]" : $2) }' /etc/resolv.conf | tr '\n' ' ')
    printf 'geo $aristochat_dollar {\n    default "$";\n}\n' > "$vars" # the only way to write a "$" in a value
    (
        umask 077
        printf '%s' "$agents" | jq -r --arg resolvers "$resolvers" '
            def quoted: gsub("\\\\"; "\\\\") | gsub("\""; "\\\"") | gsub("[$]"; "${aristochat_dollar}") | "\"" + . + "\"";
            to_entries[] | select(.value | '"$ignored"') | .key as $i | .value
            | (if .headers then .headers
               elif (.credentials.username // "") != "" then
                   {Authorization: ("Basic " + (.credentials.username + ":" + (.credentials.password // "") | @base64))}
               else {} end) as $headers
            # the page own Authorization and cookies are not for the agent
            | ({"authorization": "", "cookie": "", "origin": "", "referer": ""}
               + ($headers | with_entries(.key |= ascii_downcase))) as $all
            | "location = /agents/\($i) {",
              "    resolver \($resolvers);",
              "    set $aristochat_agent \(.url | capture("^(?<o>https?://[^/]+)").o)/;",
              "    proxy_pass $aristochat_agent;",
              "    proxy_ssl_verify off;",
              "    proxy_ssl_server_name on;",
              "    proxy_http_version 1.1;",
              "    proxy_read_timeout 3600s;",
              "    client_max_body_size 0;",
              "    proxy_hide_header WWW-Authenticate;",
              ($all | to_entries[] | "    proxy_set_header \(.key) \(.value | quoted);"),
              "}"' > "$relays"
    )

    # escaped like the original: the value goes into a javascript string
    AGENTS_ENDPOINTS=$(printf '%s' "$agents" | jq -r "to_entries | map(.key as \$i | .value | if $ignored
        then del(.headers, .credentials) + {proxy: \"/agents/\\(\$i)\"} else . end) | tojson | tojson | .[1:-1]")
    export AGENTS_ENDPOINTS
    echo "tls_ignore: $(grep -c '^location' "$relays") agent(s) relayed without checking their certificate"
}

if [ "$1" = "nginx" ]; then
    setup_auths
    setup_tls_ignore
    unset ARISTOCHAT_AUTHS
    defined_envs=$(printf '${%s} ' $(env | cut -d= -f1))
    front_app_path="/usr/share/nginx/html"
    for file in $(find "${front_app_path}" -type f -name '*.css' -o -name '*.js' -o -name '*.html')
    do
        envsubst "$defined_envs" < $file > ${file}.tmp
        mv ${file}.tmp $file
    done

    # To prevent cache issues
    sed -i 's!\(vendor\|app\)\.\([^\.]\+\)\.\(js\|css\)"!\1.\2.\3?t='$(date '+%s')'"!g' "${front_app_path}/index.html"
fi

exec "$@"