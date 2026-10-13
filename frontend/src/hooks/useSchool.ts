import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../lib/api";
import type { Exam, GradeMode, Subject } from "../lib/types";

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
    mutationFn: ({ id, ...changes }: { id: number; name?: string; mode?: GradeMode }) =>
      api.updateSubject(id, changes),
    ...settle,
  });
  const removeSubject = useMutation({
    mutationFn: (id: number) => api.deleteSubject(id),
    onMutate: (id) => qc.setQueryData<Subject[]>(KEY, (old = []) => old.filter((s) => s.id !== id)),
    onError: () => qc.invalidateQueries({ queryKey: KEY }),
  });

  const addExam = useMutation({
    mutationFn: ({ subjectId, ...exam }: { subjectId: number } & ExamChanges) => api.addExam(subjectId, exam),
    ...settle,
  });
  const editExam = useMutation({
    mutationFn: ({ id, ...changes }: { id: number } & ExamChanges) => api.updateExam(id, changes),
    ...settle,
  });
  const removeExam = useMutation({ mutationFn: (id: number) => api.deleteExam(id), ...settle });

  return { addSubject, editSubject, removeSubject, addExam, editExam, removeExam };
}
