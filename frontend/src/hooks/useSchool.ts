import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../lib/api";
import type { Exam, GradeMode, Subject } from "../lib/types";
import { showToast } from "../stores/toastStore";

const KEY = ["school", "subjects"] as const;

export const useSubjects = () => useQuery({ queryKey: KEY, queryFn: api.listSubjects });

type ExamChanges = Partial<Pick<Exam, "name" | "grade" | "weight">>;

/** Cada cambio devuelve la asignatura ya recalculada por el servidor (nota
 *  final incluida), que sustituye a la que había en la lista. */
export function useSchoolActions() {
  const qc = useQueryClient();
  const replace = (subject: Subject) =>
    qc.setQueryData<Subject[]>(KEY, (old = []) =>
      old.some((s) => s.id === subject.id) ? old.map((s) => (s.id === subject.id ? subject : s)) : [...old, subject],
    );
  const settle = { onSuccess: replace, onError: () => qc.invalidateQueries({ queryKey: KEY }) };

  const addSubject = useMutation({ mutationFn: (name: string) => api.createSubject(name), ...settle });
  const editSubject = useMutation({
    mutationFn: ({ id, ...changes }: { id: number; name?: string; mode?: GradeMode }) => api.updateSubject(id, changes),
    ...settle,
  });
  const refresh = () => qc.invalidateQueries({ queryKey: KEY });

  const removeSubject = useMutation({
    mutationFn: (id: number) => api.deleteSubject(id),
    onMutate: (id) => {
      const subject = qc.getQueryData<Subject[]>(KEY)?.find((s) => s.id === id);
      qc.setQueryData<Subject[]>(KEY, (old = []) => old.filter((s) => s.id !== id));
      return { subject };
    },
    onSuccess: (_data, _id, ctx) => {
      const subject = ctx?.subject;
      if (!subject) return;
      // Deshacer la rehace entera: nombre, forma de calcular y exámenes.
      showToast("Asignatura eliminada", async () => {
        try {
          const created = await api.createSubject(subject.name);
          if (subject.mode !== "average") await api.updateSubject(created.id, { mode: subject.mode });
          for (const { name, grade, weight } of subject.exams) await api.addExam(created.id, { name, grade, weight });
        } finally {
          refresh();
        }
      });
    },
    onError: refresh,
  });

  const addExam = useMutation({
    mutationFn: ({ subjectId, ...exam }: { subjectId: number } & ExamChanges) => api.addExam(subjectId, exam),
    ...settle,
  });
  const editExam = useMutation({
    mutationFn: ({ id, ...changes }: { id: number } & ExamChanges) => api.updateExam(id, changes),
    ...settle,
  });
  const removeExam = useMutation({
    mutationFn: (id: number) => api.deleteExam(id),
    onMutate: (id: number) => {
      for (const subject of qc.getQueryData<Subject[]>(KEY) ?? []) {
        const exam = subject.exams.find((e) => e.id === id);
        if (exam) return { exam, subjectId: subject.id };
      }
      return {};
    },
    onSuccess: (subject, _id, ctx) => {
      replace(subject);
      if (!ctx?.exam) return;
      const { name, grade, weight } = ctx.exam;
      const subjectId = ctx.subjectId;
      showToast("Examen eliminado", () => {
        api.addExam(subjectId, { name, grade, weight }).then(replace).catch(refresh);
      });
    },
    onError: settle.onError,
  });

  return { addSubject, editSubject, removeSubject, addExam, editExam, removeExam };
}
