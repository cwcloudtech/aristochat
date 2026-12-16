import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Agent } from '../../types/agent';
import styles from './AgentSelector.module.css';

interface AgentSelectorProps {
  agents: Agent[];
  selectedAgent: Agent | null;
  onSelect: (agent: Agent) => void;
}

/**
 * Autocomplete select for the agent, built like comwork-cloud-ui's model picker
 * (CwaiChat): the field filters as you type, each option shows the name over the
 * endpoint it points at, and the chevron opens the whole list. It is hand-rolled
 * rather than pulled from a library, as this app carries no UI framework.
 */
export default function AgentSelector({ agents, selectedAgent, onSelect }: AgentSelectorProps) {
  const [query, setQuery] = useState(selectedAgent?.name ?? '');
  const [isOpen, setIsOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  useEffect(() => {
    setQuery(selectedAgent?.name ?? '');
  }, [selectedAgent]);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
        setQuery(selectedAgent?.name ?? '');
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [selectedAgent]);

  const filteredAgents = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (!normalized || normalized === selectedAgent?.name?.toLowerCase()) {
      return agents;
    }
    return agents.filter(
      (agent) =>
        agent.name.toLowerCase().includes(normalized) || agent.url.toLowerCase().includes(normalized)
    );
  }, [agents, query, selectedAgent]);

  /* the highlight follows the list, which shrinks as the query narrows it */
  useEffect(() => {
    setHighlightedIndex((index) => Math.min(index, Math.max(filteredAgents.length - 1, 0)));
  }, [filteredAgents]);

  /* keyboard navigation has to bring its option into view, like a native select */
  useEffect(() => {
    if (!isOpen || !listRef.current) return;
    const option = listRef.current.querySelector(`[data-index="${highlightedIndex}"]`);
    if (option) option.scrollIntoView({ block: 'nearest' });
  }, [isOpen, highlightedIndex]);

  /* opening lands on the agent in use, not on the top of the list */
  const openList = useCallback(() => {
    const current = filteredAgents.findIndex((agent) => agent.name === selectedAgent?.name);
    setHighlightedIndex(current === -1 ? 0 : current);
    setIsOpen(true);
  }, [filteredAgents, selectedAgent]);

  function selectAgent(agent: Agent) {
    onSelect(agent);
    setQuery(agent.name);
    setIsOpen(false);
  }

  function closeList() {
    setIsOpen(false);
    setQuery(selectedAgent?.name ?? '');
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (!isOpen && (event.key === 'ArrowDown' || event.key === 'Enter')) {
      event.preventDefault();
      openList();
      return;
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setHighlightedIndex((index) => Math.min(index + 1, filteredAgents.length - 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setHighlightedIndex((index) => Math.max(index - 1, 0));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const agent = filteredAgents[highlightedIndex];
      if (agent) {
        selectAgent(agent);
      }
    } else if (event.key === 'Escape' || event.key === 'Tab') {
      closeList();
    }
  }

  return (
    <div className={styles.container} ref={containerRef}>
      <input
        ref={inputRef}
        type="text"
        role="combobox"
        aria-expanded={isOpen}
        aria-autocomplete="list"
        aria-controls="agent-listbox"
        aria-activedescendant={isOpen ? `agent-option-${highlightedIndex}` : undefined}
        className={styles.input}
        placeholder="Select an agent…"
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setHighlightedIndex(0);
          setIsOpen(true);
        }}
        onFocus={(event) => {
          /* the field holds the agent in use: typing replaces it, as in a select */
          event.target.select();
          openList();
        }}
        onKeyDown={handleKeyDown}
      />
      <button
        type="button"
        tabIndex={-1}
        aria-label={isOpen ? 'Close the agent list' : 'Open the agent list'}
        className={`${styles.toggle} ${isOpen ? styles.toggleOpen : ''}`}
        onMouseDown={(event) => {
          /* keep the focus on the field, so closing it does not reopen the list */
          event.preventDefault();
          if (isOpen) {
            closeList();
          } else {
            inputRef.current?.focus();
            openList();
          }
        }}
      >
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2">
          <path strokeLinecap="round" strokeLinejoin="round" d="m6 9 6 6 6-6" />
        </svg>
      </button>
      {isOpen && (
        <ul id="agent-listbox" role="listbox" className={styles.list} ref={listRef}>
          {filteredAgents.length === 0 && <li className={styles.empty}>No agents found</li>}
          {filteredAgents.map((agent, index) => (
            <li
              key={agent.name}
              id={`agent-option-${index}`}
              data-index={index}
              role="option"
              aria-selected={agent.name === selectedAgent?.name}
              className={`${styles.option} ${index === highlightedIndex ? styles.highlighted : ''} ${
                agent.name === selectedAgent?.name ? styles.selected : ''
              }`}
              onMouseDown={(event) => {
                event.preventDefault();
                selectAgent(agent);
              }}
              onMouseEnter={() => setHighlightedIndex(index)}
            >
              <span className={styles.optionName}>{agent.name}</span>
              <span className={styles.optionDetail}>{agent.url}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
