import { useState, useEffect, useRef } from 'react';
import { flushSync } from 'react-dom';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import Stage1 from './Stage1';
import Stage2 from './Stage2';
import Stage3 from './Stage3';
import PrintView from './PrintView';
import { rebuildMetadata } from '../councilMetadata';
import './ChatInterface.css';

// Live answers carry the backend's metadata; saved ones get it rebuilt from Stage 1 order
const stage2Metadata = (msg) => msg.metadata ?? rebuildMetadata(msg.stage1, msg.stage2);

// When the question was asked. Older messages have no created_at: fall back to the
// conversation's, which the backend saves as naive UTC (no offset).
function questionDate(conversation, question) {
  return new Date(question.created_at ?? `${conversation.created_at}Z`);
}

// Chrome suggests the page title as the PDF file name
function pdfFileName(title, date) {
  const day = date.toLocaleDateString('sv-SE'); // sv-SE formats as YYYY-MM-DD, in local time
  return `${title} - ${day}`.replace(/[\\/:*?"<>|]/g, '').trim();
}

export default function ChatInterface({
  conversation,
  conversationLoading,
  onSendMessage,
  isLoading,
  pendingStatus,
}) {
  const [input, setInput] = useState('');
  const [printMode, setPrintMode] = useState(null); // 'verdict' | 'full' while printing
  const messagesRef = useRef(null);

  // A conversation opens at the top
  useEffect(() => {
    if (messagesRef.current) messagesRef.current.scrollTop = 0;
  }, [conversation?.id]);

  // Follow the answer to the bottom only while it is streaming in. Scrolls the container
  // itself: scrollIntoView also scrolled the page sideways and hid the sidebar.
  useEffect(() => {
    const el = messagesRef.current;
    if (isLoading && el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  }, [conversation, isLoading]);

  const handleSubmit = (e) => {
    e.preventDefault();
    if (input.trim() && !isLoading) {
      onSendMessage(input);
      setInput('');
    }
  };

  const handleKeyDown = (e) => {
    // Submit on Enter (without Shift)
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit(e);
    }
  };

  if (conversationLoading) {
    return (
      <div className="chat-interface">
        <div className="loading-indicator" role="status">
          <div className="spinner"></div>
          <span>A abrir a conversa...</span>
        </div>
      </div>
    );
  }

  if (!conversation) {
    return (
      <div className="chat-interface">
        <div className="empty-state">
          <h2>Conselho de LLMs</h2>
          <p>Cria uma nova conversa para começar</p>
        </div>
      </div>
    );
  }

  // One question per conversation: export its finished answer (the one with a Stage 3)
  const answerIndex = conversation.messages.findLastIndex((m) => m.role === 'assistant' && m.stage3);
  const answer = conversation.messages[answerIndex];
  const question = conversation.messages[answerIndex - 1];
  const askedAt = answer && questionDate(conversation, question);

  const exportPdf = (mode, event) => {
    event.currentTarget.closest('details').open = false;
    const previousTitle = document.title;
    document.title = pdfFileName(conversation.title, askedAt);
    flushSync(() => setPrintMode(mode)); // PrintView must be in the DOM before the print snapshot
    window.print(); // blocks until the print dialog is closed
    document.title = previousTitle;
    setPrintMode(null);
  };

  return (
    <div className="chat-interface">
      <div className="messages-container" ref={messagesRef}>
        {answer && (
          <details className="export-menu">
            <summary>Exportar PDF</summary>
            <div className="export-options">
              <button type="button" onClick={(e) => exportPdf('verdict', e)}>Só o veredicto</button>
              <button type="button" onClick={(e) => exportPdf('full', e)}>Completo</button>
              {/* Microsoft Print to PDF draws every glyph as vector paths: ~3 MB instead of ~170 KB */}
              <p className="export-hint">No diálogo, escolhe o destino «Guardar como PDF».</p>
            </div>
          </details>
        )}
        {printMode && (
          <PrintView question={question.content} answer={answer} askedAt={askedAt} mode={printMode} />
        )}

        {conversation.messages.length === 0 ? (
          <div className="empty-state">
            <h2>Que decisão tens em mãos?</h2>
            <p>Descreve uma decisão pessoal ou de um projeto. O Contrarian, o Expansionist e o Executor analisam-na e o Chairman dá o veredicto.</p>
          </div>
        ) : (
          conversation.messages.map((msg, index) => (
            <div key={index} className="message-group">
              {msg.role === 'user' ? (
                <div className="user-message">
                  <div className="message-label">Tu</div>
                  <div className="message-content">
                    <div className="markdown-content">
                      <ReactMarkdown remarkPlugins={[remarkGfm]}>{msg.content}</ReactMarkdown>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="assistant-message">
                  <div className="message-label">Conselho</div>

                  {/* Stage 1 */}
                  {msg.loading?.stage1 && (
                    <div className="stage-loading">
                      <div className="spinner"></div>
                      <span>Fase 1: os conselheiros estão a analisar a decisão...</span>
                    </div>
                  )}
                  {msg.stage1 && <Stage1 responses={msg.stage1} />}

                  {/* Stage 2 */}
                  {msg.loading?.stage2 && (
                    <div className="stage-loading">
                      <div className="spinner"></div>
                      <span>Fase 2: revisão cruzada das respostas...</span>
                    </div>
                  )}
                  {msg.stage2 && (
                    <Stage2
                      rankings={msg.stage2}
                      labelToModel={stage2Metadata(msg).label_to_model}
                      aggregateRankings={stage2Metadata(msg).aggregate_rankings}
                    />
                  )}
                  {msg.stage3?.council_incomplete && (
                    <div className="council-incomplete" role="status">
                      <strong>Conselho incompleto:</strong>{' '}
                      {msg.stage1?.length
                        ? `só respondeu ${msg.stage1.length} conselheiro, por isso não houve revisão cruzada nem veredicto do Chairman.`
                        : 'nenhum conselheiro respondeu.'}{' '}
                      Os modelos gratuitos estão sobrecarregados; tenta de novo dentro de alguns minutos.
                    </div>
                  )}

                  {/* Stage 3 */}
                  {msg.loading?.stage3 && (
                    <div className="stage-loading">
                      <div className="spinner"></div>
                      <span>Fase 3: o Chairman está a preparar o veredicto...</span>
                    </div>
                  )}
                  {msg.stage3 && <Stage3 finalResponse={msg.stage3} />}
                </div>
              )}
            </div>
          ))
        )}

        {pendingStatus === 'waiting' && (
          <div className="loading-indicator" role="status">
            <div className="spinner"></div>
            <span>O conselho ainda está a trabalhar nesta pergunta… A resposta aparece aqui quando estiver pronta.</span>
          </div>
        )}
        {pendingStatus === 'failed' && (
          <div className="council-incomplete" role="status">
            A resposta não chegou. Cria uma nova conversa para tentar de novo.
          </div>
        )}

        {isLoading && (
          <div className="loading-indicator">
            <div className="spinner"></div>
            <span>A consultar o conselho...</span>
          </div>
        )}
      </div>

      {conversation.messages.length === 0 && (
        <form className="input-form" onSubmit={handleSubmit}>
          <textarea
            className="message-input"
            placeholder="Descreve a decisão que tens de tomar e dá contexto: o que já existe, as restrições (tempo, dinheiro, pessoas), o que já está decidido, as opções em cima da mesa e o prazo. (Enter para enviar, Shift+Enter para mudar de linha)"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            disabled={isLoading}
            rows={3}
          />
          <button
            type="submit"
            className="send-button"
            disabled={!input.trim() || isLoading}
          >
            Enviar
          </button>
        </form>
      )}
    </div>
  );
}
