import React from 'react';
import ReactMarkdown from 'react-markdown';
import remarkBreaks from 'remark-breaks';
import remarkGfm from 'remark-gfm';
import catIcon from '../../assets/cat.png';
import { useTypewriter } from '../../hooks/useTypewriter';
import { ChatUsage, MessageRole } from '../../types/chat';
import { highlightCode } from '../../utils/highlightCode';
import ErrorConsole from '../ErrorConsole/ErrorConsole';
import styles from './Message.module.css';

interface MessageProps {
  role: MessageRole;
  content: string;
  usage?: ChatUsage;
  detail?: string;
  reproduce?: string;
}

interface CodeProps {
  className?: string;
  children?: React.ReactNode;
}

function CodeBlock({ className, children }: CodeProps) {
  const text = String(children).replace(/\n$/, '');
  const isBlock = /language-/.test(className || '') || text.includes('\n');

  if (!isBlock) {
    return <code className={className}>{children}</code>;
  }

  return <code className={className}>{highlightCode(text)}</code>;
}

export default function Message({ role, content, usage, detail, reproduce }: MessageProps) {
  const isUser = role === 'user';
  const isError = role === 'error';
  const { displayedText, isTyping } = useTypewriter(content, role === 'assistant');

  if (isError) {
    return (
      <div className={styles.row}>
        <img src={catIcon} alt="" className={styles.avatar} />
        <div className={styles.column}>
          <div className={`${styles.bubble} ${styles.bubbleError}`} role="alert">
            <p className={styles.plainText}>{content}</p>
            <ErrorConsole text={detail} />
            <ErrorConsole text={reproduce} title="Request to reproduce" defaultOpen={false} />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={`${styles.row} ${isUser ? styles.rowUser : ''}`}>
      {!isUser && <img src={catIcon} alt="" className={styles.avatar} />}
      <div className={styles.column}>
        <div className={`${styles.bubble} ${isUser ? styles.bubbleUser : styles.bubbleAssistant}`}>
          {isUser ? (
            <p className={styles.plainText}>{content}</p>
          ) : (
            <div className={`${styles.markdown} ${isTyping ? styles.typingCursor : ''}`}>
              <ReactMarkdown remarkPlugins={[remarkGfm, remarkBreaks]} components={{ code: CodeBlock }}>
                {displayedText}
              </ReactMarkdown>
            </div>
          )}
        </div>
        {usage && !isTyping && (
          <span className={styles.usage}>
            Usage: {usage.total} tokens (prompt: {usage.prompt}, completion: {usage.completion})
          </span>
        )}
      </div>
    </div>
  );
}
