import { useEffect, useState } from "react";
import { useSchoolActions, useSubjects } from "../../hooks/useSchool";
import { cn } from "../../lib/cn";
import type { GradeMode, Subject } from "../../lib/types";
import { PlusIcon, XIcon } from "../icons";
import { SkeletonRows } from "../Splash";

const MODES: { value: GradeMode; label: string }[] = [
  { value: "average", label: "Media" },
  { value: "weighted", label: "Ponderada" },
];

const fmt = (n: number) => n.toLocaleString("es-ES", { maximumFractionDigits: 2 });

/** "7,5" o "7.5" → 7.5; vacío → null; cualquier otra cosa → undefined (no válido). */
const parseNumber = (text: string, max: number): number | null | undefined => {
  const clean = text.trim().replace(",", ".");
  if (!clean) return null;
  const n = Number(clean);
  return Number.isFinite(n) && n >= 0 && n <= max ? n : undefined;
};

export function Subjects() {
  const { data: subjects = [], isLoading } = useSubjects();
  const actions = useSchoolActions();
  const [name, setName] = useState("");

  return (
    <section className="card">
      <header className="mb-1 flex items-baseline justify-between">
        <h2 className="text-[17px] font-semibold text-ink">Asignaturas</h2>
        {subjects.length > 0 && (
          <span className="text-[15px] font-semibold tabular-nums text-accent">{subjects.length}</span>
        )}
      </header>

      {isLoading && <SkeletonRows />}
      {!isLoading && subjects.length === 0 && (
        <p className="py-6 text-center text-[15px] text-muted">
          Añade tu primera asignatura para llevar la cuenta de sus notas.
        </p>
      )}

      <div className="divide-y divide-line">
        {subjects.map((subject) => (
          <SubjectBlock key={subject.id} subject={subject} actions={actions} />
        ))}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) return;
          actions.addSubject.mutate(name.trim());
          setName("");
        }}
        className={cn("flex items-center gap-3 px-1 pt-3", subjects.length > 0 && "border-t border-line")}
      >
        <span className="grid size-[22px] shrink-0 place-items-center text-2xl font-light leading-none text-accent">+</span>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Añadir asignatura"
          enterKeyHint="done"
          className="w-full bg-transparent py-1.5 text-[15px] text-ink outline-none placeholder:text-muted"
        />
        {name.trim() && (
          <button type="submit" className="text-[15px] font-semibold text-accent active:opacity-60">
            Añadir
          </button>
        )}
      </form>
    </section>
  );
}

function SubjectBlock({ subject, actions }: { subject: Subject; actions: ReturnType<typeof useSchoolActions> }) {
  const weighted = subject.mode === "weighted";
  const graded = subject.exams.filter((e) => e.grade !== null).length;
  const partial = graded > 0 && graded < subject.exams.length;
  const weightsOff = weighted && subject.exams.length > 0 && subject.weight_total !== 100;

  return (
    <div className="py-4 first:pt-2">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <TextField
            value={subject.name}
            label="Nombre de la asignatura"
            onCommit={(name) => name && actions.editSubject.mutate({ id: subject.id, name })}
            className="w-full text-[17px] font-semibold text-ink"
          />
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2">
            {/* Cómo se calcula la nota final */}
            <div className="flex rounded-[9px] bg-fill p-0.5 text-[13px] font-medium" role="group" aria-label="Cálculo de la nota final">
              {MODES.map((m) => (
                <button
                  key={m.value}
                  onClick={() => actions.editSubject.mutate({ id: subject.id, mode: m.value })}
                  aria-pressed={subject.mode === m.value}
                  className={cn(
                    "rounded-[7px] px-3 py-1 transition",
                    subject.mode === m.value ? "bg-surface text-ink shadow-sm dark:bg-faint" : "text-muted hover:text-ink",
                  )}
                >
                  {m.label}
                </button>
              ))}
            </div>
            <button
              onClick={() => {
                if (confirm(`¿Borrar "${subject.name}" y todas sus notas?`)) actions.removeSubject.mutate(subject.id);
              }}
              className="text-[13px] text-muted transition hover:text-danger active:opacity-60"
            >
              Borrar asignatura
            </button>
          </div>
        </div>

        {/* Nota final */}
        <div className="shrink-0 text-right">
          <div
            className={cn(
              "text-[28px] font-bold leading-none tabular-nums tracking-tight",
              subject.final_grade === null ? "text-faint" : subject.final_grade < 5 ? "text-danger" : "text-ink",
            )}
          >
            {subject.final_grade === null ? "–" : fmt(subject.final_grade)}
          </div>
          <div className="mt-1 text-[11px] font-semibold uppercase tracking-wide text-muted">
            {partial ? "Hasta ahora" : "Nota final"}
          </div>
        </div>
      </div>

      {subject.exams.length > 0 && (
        <div className="mt-3">
          <div className="flex items-center gap-2 pb-1 text-[11px] font-semibold uppercase tracking-wide text-muted">
            <span className="min-w-0 flex-1">Examen</span>
            <span className="w-14 text-right">Nota</span>
            {weighted && <span className="w-14 text-right">Peso %</span>}
            <span className="w-6" />
          </div>
          <ul className="divide-y divide-line border-y border-line">
            {subject.exams.map((exam) => (
              <li key={exam.id} className="group flex items-center gap-2 py-1">
                <TextField
                  value={exam.name}
                  label="Nombre del examen"
                  placeholder="Examen"
                  onCommit={(name) => actions.editExam.mutate({ id: exam.id, name })}
                  className="min-w-0 flex-1 py-1.5 text-[15px] text-ink"
                />
                <NumberField
                  value={exam.grade}
                  max={10}
                  label={`Nota de ${exam.name || "examen"}`}
                  onCommit={(grade) => actions.editExam.mutate({ id: exam.id, grade })}
                  className={cn("font-semibold", exam.grade !== null && exam.grade < 5 ? "text-danger" : "text-ink")}
                />
                {weighted && (
                  <NumberField
                    value={exam.weight}
                    max={100}
                    label={`Peso de ${exam.name || "examen"} en %`}
                    onCommit={(weight) => actions.editExam.mutate({ id: exam.id, weight })}
                    className="text-muted"
                  />
                )}
                <button
                  onClick={() => actions.removeExam.mutate(exam.id)}
                  aria-label={`Borrar ${exam.name || "examen"}`}
                  className="grid w-6 place-items-center text-faint transition hover:text-danger pointer-fine:opacity-0 pointer-fine:group-hover:opacity-100 pointer-fine:focus:opacity-100"
                >
                  <XIcon width={16} height={16} />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <button
          onClick={() => actions.addExam.mutate({ subjectId: subject.id, name: `Examen ${subject.exams.length + 1}` })}
          className="flex items-center gap-1 py-1 text-[15px] text-accent active:opacity-60"
        >
          <PlusIcon width={16} height={16} /> Añadir examen
        </button>
        {weightsOff && (
          <span className="text-[13px] text-danger">
            Los pesos suman {fmt(subject.weight_total)} %, no 100 %
          </span>
        )}
      </div>
    </div>
  );
}

/** Texto que se edita en el sitio y se guarda al salir del campo o con Intro. */
function TextField({
  value,
  onCommit,
  label,
  placeholder,
  className,
}: {
  value: string;
  onCommit: (value: string) => void;
  label: string;
  placeholder?: string;
  className?: string;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);

  return (
    <input
      value={draft}
      aria-label={label}
      placeholder={placeholder}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        const next = draft.trim();
        if (next !== value) onCommit(next);
        setDraft(next || value);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") {
          setDraft(value);
          requestAnimationFrame(() => (e.target as HTMLInputElement).blur());
        }
      }}
      className={cn("rounded-md bg-transparent outline-none placeholder:text-faint focus:bg-fill/60", className)}
    />
  );
}

/** Número (nota o peso). Acepta coma o punto; vacío lo deja sin valor. */
function NumberField({
  value,
  max,
  onCommit,
  label,
  className,
}: {
  value: number | null;
  max: number;
  onCommit: (value: number | null) => void;
  label: string;
  className?: string;
}) {
  const shown = value === null ? "" : fmt(value);
  const [draft, setDraft] = useState(shown);
  const [invalid, setInvalid] = useState(false);
  useEffect(() => setDraft(shown), [shown]);

  return (
    <input
      value={draft}
      aria-label={label}
      aria-invalid={invalid}
      inputMode="decimal"
      placeholder="–"
      onChange={(e) => {
        setDraft(e.target.value);
        setInvalid(parseNumber(e.target.value, max) === undefined);
      }}
      onFocus={(e) => e.currentTarget.select()}
      onBlur={() => {
        const next = parseNumber(draft, max);
        setInvalid(false);
        if (next === undefined) return setDraft(shown); // no válido: se deja como estaba
        if (next !== value) onCommit(next);
        setDraft(next === null ? "" : fmt(next));
      }}
      onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
      className={cn(
        "w-14 rounded-md bg-fill/60 py-1.5 text-right text-[15px] tabular-nums outline-none ring-accent placeholder:text-faint focus:ring-2",
        "px-2",
        invalid && "ring-2 !ring-danger",
        className,
      )}
    />
  );
}
