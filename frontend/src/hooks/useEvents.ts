import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api } from "../lib/api";
import type { CalEvent } from "../lib/types";

export interface ParsedEvent extends CalEvent {
  startDate: Date;
  endDate: Date;
}

export function useEvents(start: Date, end: Date) {
  return useQuery({
    queryKey: ["events", start.toISOString(), end.toISOString()],
    queryFn: () => api.listEvents(start, end),
    select: (events): ParsedEvent[] =>
      events.map((e) => ({ ...e, startDate: new Date(e.start), endDate: new Date(e.end) })),
    placeholderData: keepPreviousData, // sin parpadeo al cambiar de día
  });
}
