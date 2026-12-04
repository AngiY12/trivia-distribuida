import { useState, type FormEvent } from 'react';
import type { AppState, TriviaAppController } from '../TriviaAppController';

interface QuestionDraft {
  text: string;
  options: string[];
  correctOptionIndex: number;
  timeLimitMs: number;
}

function makeDraft(): QuestionDraft {
  return {
    text: '',
    options: ['', '', '', ''],
    correctOptionIndex: 0,
    timeLimitMs: 15000,
  };
}

interface Props {
  controller: TriviaAppController;
  state: AppState;
  onCreated: () => void;
}

export function CreateQuizView({ controller, state, onCreated }: Props) {
  const [title, setTitle] = useState('');
  const [drafts, setDrafts] = useState<QuestionDraft[]>([makeDraft()]);
  const [notice, setNotice] = useState<string | null>(null);

  const updateDraft = (index: number, patch: Partial<QuestionDraft>) => {
    setDrafts((current) =>
      current.map((draft, i) => (i === index ? { ...draft, ...patch } : draft)),
    );
  };

  const updateOption = (questionIndex: number, optionIndex: number, value: string) => {
    setDrafts((current) =>
      current.map((draft, i) =>
        i === questionIndex
          ? {
              ...draft,
              options: draft.options.map((option, j) => (j === optionIndex ? value : option)),
            }
          : draft,
      ),
    );
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setNotice(null);

    if (!title.trim()) {
      setNotice('El título del quiz es obligatorio');
      return;
    }

    const questions = drafts.map((draft) => ({
      text: draft.text.trim(),
      options: draft.options.map((option) => option.trim()),
      correctOptionIndex: draft.correctOptionIndex,
      timeLimitMs: Number(draft.timeLimitMs),
    }));

    const invalid = questions.some(
      (question) =>
        !question.text ||
        question.options.some((option) => !option) ||
        question.timeLimitMs <= 0,
    );
    if (invalid) {
      setNotice('Completa el enunciado, las opciones y el tiempo de cada pregunta');
      return;
    }

    try {
      await controller.createQuiz({ title: title.trim(), questions });
      setTitle('');
      setDrafts([makeDraft()]);
      setNotice('Quiz creado y replicado al nodo pasivo.');
      onCreated();
    } catch {
      // El controlador ya expone el error.
    }
  };

  return (
    <section className="card">
      <div className="card-head">
        <div>
          <h2>Crear quiz</h2>
          <p className="muted">El quiz se persiste como evento y se replica al nodo pasivo.</p>
        </div>
      </div>

      <form className="stack" onSubmit={submit}>
        <label className="field">
          <span>Título</span>
          <input
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="Ej. Cultura general"
          />
        </label>

        {drafts.map((draft, questionIndex) => (
          <div className="question-editor" key={questionIndex}>
            <div className="question-editor-head">
              <strong>Pregunta {questionIndex + 1}</strong>
              {drafts.length > 1 && (
                <button
                  type="button"
                  className="ghost"
                  onClick={() =>
                    setDrafts((current) => current.filter((_, i) => i !== questionIndex))
                  }
                >
                  Quitar
                </button>
              )}
            </div>

            <label className="field">
              <span>Enunciado</span>
              <input
                value={draft.text}
                onChange={(event) =>
                  updateDraft(questionIndex, { text: event.target.value })
                }
                placeholder="¿Cuál es la capital de…?"
              />
            </label>

            <div className="options-grid">
              {draft.options.map((option, optionIndex) => (
                <label className="option-row" key={optionIndex}>
                  <input
                    type="radio"
                    name={`correct-${questionIndex}`}
                    checked={draft.correctOptionIndex === optionIndex}
                    onChange={() =>
                      updateDraft(questionIndex, { correctOptionIndex: optionIndex })
                    }
                  />
                  <input
                    value={option}
                    onChange={(event) =>
                      updateOption(questionIndex, optionIndex, event.target.value)
                    }
                    placeholder={`Opción ${optionIndex + 1}`}
                  />
                </label>
              ))}
            </div>

            <label className="field inline">
              <span>Tiempo límite (ms)</span>
              <input
                type="number"
                min={3000}
                step={1000}
                value={draft.timeLimitMs}
                onChange={(event) =>
                  updateDraft(questionIndex, { timeLimitMs: Number(event.target.value) })
                }
              />
            </label>
          </div>
        ))}

        <div className="row">
          <button
            type="button"
            className="secondary"
            onClick={() => setDrafts((current) => [...current, makeDraft()])}
          >
            + Añadir pregunta
          </button>
          <button type="submit" disabled={state.pendingAction === 'create'}>
            {state.pendingAction === 'create' ? 'Creando…' : 'Crear quiz'}
          </button>
        </div>

        {notice && <p className="notice">{notice}</p>}
      </form>
    </section>
  );
}
