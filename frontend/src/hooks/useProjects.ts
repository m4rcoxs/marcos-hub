import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../lib/api";
import type { Project } from "../lib/types";
import { showToast } from "../stores/toastStore";
import { useUI } from "../stores/uiStore";

const KEY = ["projects"] as const;

export const useProjects = () => useQuery({ queryKey: KEY, queryFn: api.listProjects });

type Changes = Partial<Omit<Project, "id">>;

/** Los cambios se ven al instante y la respuesta del servidor (que limpia
 *  enlaces, p. ej. añade https://) sustituye al proyecto. */
export function useProjectActions() {
  const qc = useQueryClient();
  const put = (project: Project) =>
    qc.setQueryData<Project[]>(KEY, (old) => old?.map((p) => (p.id === project.id ? project : p)));
  const fail = () => qc.invalidateQueries({ queryKey: KEY });

  const add = useMutation({
    mutationFn: (project: Changes & { name: string }) => api.createProject(project),
    onSuccess: (project) => qc.setQueryData<Project[]>(KEY, (old) => [...(old ?? []), project]),
    onError: fail,
  });
  const edit = useMutation({
    mutationFn: ({ id, ...changes }: { id: number } & Changes) => api.updateProject(id, changes),
    onMutate: ({ id, ...changes }) =>
      qc.setQueryData<Project[]>(KEY, (old) => old?.map((p) => (p.id === id ? { ...p, ...changes } : p))),
    // Solo la última respuesta: una anterior que llegara tarde desharía lo escrito después.
    onSuccess: (project) => {
      if (qc.isMutating({ mutationKey: ["projects", "edit"] }) <= 1) put(project);
    },
    mutationKey: ["projects", "edit"],
    onError: fail,
  });
  const remove = useMutation({
    mutationFn: (id: number) => api.deleteProject(id),
    onMutate: (id) => {
      const project = qc.getQueryData<Project[]>(KEY)?.find((p) => p.id === id);
      qc.setQueryData<Project[]>(KEY, (old) => old?.filter((p) => p.id !== id));
      return { project };
    },
    onSuccess: (_void, _id, ctx) => {
      const project = ctx?.project;
      if (!project) return;
      // Deshacer lo vuelve a crear tal cual (con otro número) y lo abre.
      showToast("Proyecto eliminado", () => {
        const { id: _old, ...fields } = project;
        api
          .createProject(fields)
          .then((restored) => {
            qc.setQueryData<Project[]>(KEY, (old) => [...(old ?? []), restored]);
            useUI.getState().openProject(restored.id);
          })
          .catch(fail);
      });
    },
    onError: fail,
  });

  return { add, edit, remove };
}
