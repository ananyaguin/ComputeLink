import { useState } from "react";
import { api } from "../api";
import type { AssistantReply } from "../types";
import { Button, Field, inputClass } from "../ui";
import type { PanelProps } from "./props";

const PROMPTS = [
  "Which submissions await approval?",
  "Which tasks are delayed?",
  "Which contributors disconnected?",
  "Which devices have the highest recent performance?",
  "Should this task be reassigned?",
  "What should I inspect before approving a result?",
];

export function Assistant({ data, masterToken, reportError }: PanelProps) {
  const [question, setQuestion] = useState(PROMPTS[0]);
  const [reply, setReply] = useState<AssistantReply | null>(null);
  const [busy, setBusy] = useState(false);

  async function ask(text: string) {
    setBusy(true);
    setQuestion(text);
    try {
      const next = await api.assistant(data.session.id, masterToken, text);
      setReply(next);
    } catch (caught) {
      reportError(caught instanceof Error ? caught.message : "Assistant unavailable.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <section className="rounded-2xl border border-line bg-card/90 p-4">
        <h2 className="text-sm font-semibold">Owner AI Assistant</h2>
        <p className="mt-1 text-sm text-muted">
          Answers use live coordinator records. This assistant recommends only — it cannot approve, reject, publish, or start work.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          {PROMPTS.map((prompt) => (
            <button
              key={prompt}
              type="button"
              className="rounded-full border border-line px-3 py-1 text-xs text-muted hover:border-accent/40 hover:text-text"
              onClick={() => void ask(prompt)}
            >
              {prompt}
            </button>
          ))}
        </div>
        <form
          className="mt-4 space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            void ask(question);
          }}
        >
          <Field label="Question">
            <textarea
              className={inputClass}
              rows={3}
              value={question}
              maxLength={500}
              onChange={(event) => setQuestion(event.target.value)}
            />
          </Field>
          <Button type="submit" disabled={busy || !question.trim()}>
            {busy ? "Asking…" : "Ask"}
          </Button>
        </form>
      </section>
      {reply ? (
        <section className="rounded-2xl border border-line bg-card/90 p-4">
          <p className="text-xs text-muted">Mode · {reply.mode}</p>
          <p className="mt-2 text-sm leading-6 whitespace-pre-wrap">{reply.answer}</p>
          {reply.evidence.length > 0 ? (
            <ul className="mt-3 space-y-1 text-xs text-muted">
              {reply.evidence.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
