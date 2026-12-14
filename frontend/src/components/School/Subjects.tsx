import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useState } from "react";
import { useSchoolActions, useSubjects } from "../../hooks/useSchool";
import { cn } from "../../lib/cn";
import type { GradeMode, Subject } from "../../lib/types";
import { ChevronRight, PlusIcon, XIcon } from "../icons";
import { useConfirmDelete } from "../Popover";
import { SkeletonRows } from "../Splash";
import { Segmented } from "../Segmented";
import { SwipeBackdrop, useSwipeActions } from "../Swipe";

const OPEN_KEY = "hub-subjects-open";
const readOpen = (): number[] => {
  try {
    const saved = JSON.parse(localStorage.getItem(OPEN_KEY) ?? "[]");
    return Array.isArray(saved) ? saved : [];
  } catch {
    return [];
  }
};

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

  // Qué asignaturas están desplegadas (se recuerda en este dispositivo).
  // Contraída, cada una enseña solo su nombre y su nota.
  const [open, setOpen] = useState<number[]>(readOpen);
  const saveOpen = (next: number[]) => {
    setOpen(next);
    try {
      localStorage.setItem(OPEN_KEY, JSON.stringify(next));
    } catch {
      /* almacenamiento no disponible */
    }
  };
  const toggle = (id: number) => saveOpen(open.includes(id) ? open.filter((x) => x !== id) : [...open, id]);
  const allOpen = subjects.length > 0 && subjects.every((s) => open.includes(s.id));

  return (
    <section className="section">
      <header className="mb-1 flex items-baseline justify-between">
        <h2 className="text-[17px] font-semibold text-ink">Asignaturas</h2>
        {subjects.length > 0 && (
          <button
            onClick={() => saveOpen(allOpen ? [] : subjects.map((s) => s.id))}
            className="text-[15px] text-accent active:opacity-60"
          >
            {allOpen ? "Contraer todas" : "Desplegar todas"}
          </button>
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
          <SubjectBlock
            key={subject.id}
            subject={subject}
            actions={actions}
            open={open.includes(subject.id)}
            onToggle={() => toggle(subject.id)}
          />
        ))}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) return;
          // Una asignatura recién creada se abre, lista para meterle exámenes.
          actions.addSubject.mutate(name.trim(), { onSuccess: (created) => saveOpen([...open, created.id]) });
          setName("");
        }}
        className={cn("flex items-center gap-3 px-1 pt-3", subjects.length > 0 && "border-t border-line")}
      >
        <span className="grid size-[22px] shrink-0 place-items-center text-2xl font-light leading-none text-accent">
          +
        </span>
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

interface BlockProps {
  subject: Subject;
  actions: ReturnType<typeof useSchoolActions>;
  open: boolean;
  onToggle: () => void;
}

/** Lo que pregunta el aviso antes de borrar una asignatura (botón o deslizar). */
const deleteSubject = (subject: Subject, actions: BlockProps["actions"]) => ({
  title: `¿Eliminar «${subject.name}»?`,
  message: "Se borrarán también todas sus notas.",
  onConfirm: () => actions.removeSubject.mutate(subject.id),
});

function SubjectBlock({ subject, actions, open, onToggle }: BlockProps) {
  const reduceMotion = useReducedMotion();
  // Contraída, en el móvil se puede deslizar a la izquierda para borrarla
  // (desplegada está el botón "Borrar asignatura", que también sirve en el ordenador).
  const confirmDelete = useConfirmDelete();
  const swipe = useSwipeActions<HTMLButtonElement>({
    onLeft: (row) => confirmDelete.ask(row, deleteSubject(subject, actions)),
    disabled: open,
  });
  const weighted = subject.mode === "weighted";
  const graded = subject.exams.filter((e) => e.grade !== null).length;
  const partial = graded > 0 && graded < subject.exams.length;
  const weightsOff = weighted && subject.exams.length > 0 && subject.weight_total !== 100;

  const grade = (
    <div className="shrink-0 text-right">
      <div
        className={cn(
          "text-[26px] font-bold leading-none tabular-nums tracking-tight",
          subject.final_grade === null ? "text-faint" : subject.final_grade < 5 ? "text-danger" : "text-ink",
        )}
      >
        {subject.final_grade === null ? "–" : fmt(subject.final_grade)}
      </div>
      <div className="mt-1 text-[11px] font-semibold uppercase tracking-wide text-muted">
        {partial ? "Hasta ahora" : "Nota final"}
      </div>
    </div>
  );
  const chevron = (
    <ChevronRight
      width={18}
      height={18}
      className={cn("shrink-0 text-muted transition-transform duration-200", open && "rotate-90")}
    />
  );

  return (
    <div className="py-3">
      {/* Encabezado: nombre y nota. Contraída, toda la fila sirve para abrirla;
          desplegada, el nombre pasa a ser editable y abre/cierra la flecha. */}
      {open ? (
        <div className="flex items-center gap-2">
          <button
            onClick={onToggle}
            aria-label={`Contraer ${subject.name}`}
            aria-expanded
            className="-ml-1 grid size-8 place-items-center rounded-lg active:opacity-60"
          >
            {chevron}
          </button>
          <TextField
            value={subject.name}
            label="Nombre de la asignatura"
            onCommit={(name) => name && actions.editSubject.mutate({ id: subject.id, name })}
            className="min-w-0 flex-1 text-[17px] font-semibold text-ink"
          />
          <button onClick={onToggle} tabIndex={-1} aria-hidden className="active:opacity-60">
            {grade}
          </button>
        </div>
      ) : (
        // isolate: sin él, Safari no recorta bien la fila mientras se desliza.
        <div className="relative isolate -mx-2 overflow-hidden rounded-xl">
          {swipe.touch && <SwipeBackdrop x={swipe.x} remove />}
          <motion.button
            ref={swipe.ref}
            style={{ x: swipe.x }}
            onClick={onToggle}
            aria-expanded={false}
            className="relative flex w-full items-center gap-2 rounded-xl bg-surface px-2 py-1 text-left transition-colors active:bg-fill pointer-fine:hover:bg-fill/60"
          >
            <span className="-ml-1 grid size-8 place-items-center">{chevron}</span>
            <span className="min-w-0 flex-1 truncate text-[17px] font-semibold text-ink">{subject.name}</span>
            {grade}
          </motion.button>
        </div>
      )}
      {confirmDelete.dialog}

      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={reduceMotion ? { duration: 0 } : { type: "spring", bounce: 0, duration: 0.3 }}
            className="overflow-hidden"
          >
            <SubjectBody subject={subject} actions={actions} weighted={weighted} weightsOff={weightsOff} />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function SubjectBody({
  subject,
  actions,
  weighted,
  weightsOff,
}: Pick<BlockProps, "subject" | "actions"> & { weighted: boolean; weightsOff: boolean }) {
  const confirmDelete = useConfirmDelete();
  // Solo queda un examen sin nota: en gris, lo que hay que sacar para el 5.
  const needed = subject.needed_to_pass;
  const neededExam = needed && subject.exams.find((e) => e.id === needed.exam_id);
  const neededName = neededExam?.name ? `«${neededExam.name}»` : "el examen que falta";

  return (
    <div className="pl-9 pt-2">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            {/* Cómo se calcula la nota final */}
            <Segmented
              label="Cálculo de la nota final"
              options={MODES}
              value={subject.mode}
              onChange={(mode) => actions.editSubject.mutate({ id: subject.id, mode })}
            />
            <button
              onClick={(e) => confirmDelete.ask(e.currentTarget, deleteSubject(subject, actions))}
              className="text-[13px] text-muted transition hover:text-danger active:opacity-60"
            >
              Borrar asignatura
            </button>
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
                  hint={
                    needed?.exam_id === exam.id && needed.grade > 0 && needed.grade <= 10
                      ? fmt(needed.grade)
                      : undefined
                  }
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
                  onClick={(e) =>
                    confirmDelete.ask(e.currentTarget, {
                      title: `¿Eliminar «${exam.name || "examen"}»?`,
                      message: "Su nota dejará de contar en la media.",
                      onConfirm: () => actions.removeExam.mutate(exam.id),
                    })
                  }
                  aria-label={`Borrar ${exam.name || "examen"}`}
                  className="grid w-6 place-items-center text-faint transition hover:text-danger pointer-fine:opacity-0 pointer-fine:group-hover:opacity-100 pointer-fine:focus:opacity-100"
                >
                  <XIcon width={16} height={16} />
                </button>
              </li>
            ))}
          </ul>
          {needed && (
            <p className={cn("mt-2 text-[13px]", needed.grade > 10 ? "text-danger" : "text-muted")}>
              {needed.grade === 0
                ? `Ya tienes el aprobado: te vale cualquier nota en ${neededName}.`
                : needed.grade > 10
                  ? `Ni con un 10 en ${neededName} llegarías al 5.`
                  : `Para aprobar necesitas un ${fmt(needed.grade)} en ${neededName}.`}
            </p>
          )}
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
          <span className="text-[13px] text-danger">Los pesos suman {fmt(subject.weight_total)} %, no 100 %</span>
        )}
      </div>

      {confirmDelete.dialog}
    </div>
  );
}

/** Texto que se edita en el sitio y se guarda al salir del campo o con Intro. */
export function TextField({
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

/** Número (nota o peso). Acepta coma o punto; vacío lo deja sin valor.
 *  `hint` se ve en gris mientras está vacío (la nota que haría falta). */
function NumberField({
  value,
  max,
  onCommit,
  label,
  hint,
  className,
}: {
  value: number | null;
  max: number;
  onCommit: (value: number | null) => void;
  label: string;
  hint?: string;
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
      placeholder={hint ?? "–"}
      title={hint && `Para aprobar necesitas un ${hint}`}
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
        hint && "placeholder:font-normal placeholder:text-muted",
        className,
      )}
    />
  );
}
