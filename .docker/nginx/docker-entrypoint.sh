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

if [ "$1" = "nginx" ]; then
    setup_auths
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