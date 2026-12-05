import { createPortal } from 'react-dom';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { deAnonymizeText, rebuildMetadata } from '../councilMetadata';

const shortName = (model) => model.split('/')[1] || model;

function Markdown({ children }) {
  return (
    <div className="markdown-content">
      <ReactMarkdown remarkPlugins={[remarkGfm]}>{children}</ReactMarkdown>
    </div>
  );
}

/**
 * Print-only copy of one council answer, rendered straight into <body> so that
 * @media print can hide the whole app (#root) and print just this.
 * mode: 'verdict' (question + Stage 3) or 'full' (question + all stages, every tab expanded).
 */
export default function PrintView({ question, answer, askedAt, mode }) {
  const { stage1 = [], stage2 = [], stage3 } = answer;
  const meta = answer.metadata || rebuildMetadata(stage1, stage2);
  const full = mode === 'full';

  return createPortal(
    <div className="print-view">
      <header className="print-header">
        <h1>Conselho de LLMs</h1>
        <p>Pergunta feita a {askedAt.toLocaleString('pt-PT', { dateStyle: 'long', timeStyle: 'short' })}</p>
        <p>
          Conselheiros: {stage1.map((r) => shortName(r.model)).join('; ')}
          {!stage3.council_incomplete && <> · Chairman: {shortName(stage3.model)}</>}
        </p>
      </header>

      <section className="print-section">
        <h2>Pergunta</h2>
        <Markdown>{question}</Markdown>
      </section>

      {full && (
        <section className="print-section print-page-break">
          <h2>Fase 1: Conselheiros</h2>
          {stage1.map((r, i) => (
            <article key={i} className="print-item">
              <h3>{shortName(r.model)}</h3>
              <Markdown>{r.response}</Markdown>
            </article>
          ))}
        </section>
      )}

      {full && stage2.length > 0 && (
        <section className="print-section print-page-break">
          <h2>Fase 2: Revisão cruzada</h2>
          <p className="print-note">
            As respostas foram avaliadas de forma anónima (Resposta A, B, C…); os nomes aparecem aqui só para facilitar a leitura.
          </p>
          {stage2.map((r, i) => (
            <article key={i} className="print-item">
              <h3>Avaliação de {shortName(r.model)}</h3>
              <Markdown>{deAnonymizeText(r.ranking, meta.label_to_model)}</Markdown>
            </article>
          ))}
          {meta.aggregate_rankings.length > 0 && (
            <article className="print-item">
              <h3>Classificação agregada (posição média, quanto mais baixa melhor)</h3>
              <ol>
                {meta.aggregate_rankings.map((agg) => (
                  <li key={agg.model}>
                    {shortName(agg.model)}: {agg.average_rank.toFixed(2).replace('.', ',')} ({agg.rankings_count}{' '}
                    {agg.rankings_count === 1 ? 'voto' : 'votos'})
                  </li>
                ))}
              </ol>
            </article>
          )}
        </section>
      )}

      <section className={`print-section${full ? ' print-page-break' : ''}`}>
        <h2>Fase 3: Veredicto</h2>
        <p className="print-note">
          {stage3.council_incomplete
            ? `Conselho incompleto: só respondeu ${shortName(stage3.model)}, sem revisão cruzada nem veredicto do Chairman.`
            : `Chairman: ${shortName(stage3.model)}`}
        </p>
        <Markdown>{stage3.response}</Markdown>
      </section>

      <footer className="print-footer">Gerado por modelos de IA, não é aconselhamento profissional.</footer>
    </div>,
    document.body
  );
}
