import { useQuery } from "@tanstack/react-query";
import { api } from "../lib/api";

/** Cambia una vez al día: con mirarlo al volver a la app basta. */
export const useNews = () => useQuery({ queryKey: ["news"], queryFn: api.news, staleTime: 5 * 60_000 });
