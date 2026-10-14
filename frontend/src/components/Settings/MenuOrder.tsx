import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { usePreferences, useSetPreferences } from "../../hooks/usePreferences";
import { cn } from "../../lib/cn";
import { GripIcon } from "../icons";
import { AREAS, orderAreas } from "../Menu/Menu";
import { restrictToVerticalAxis } from "../TodoList/restrictToVerticalAxis";

/** Ajustes → orden de las áreas del menú lateral. Se arrastran por el asa
 *  (≡), como en las listas editables de iOS; el orden se guarda en el
 *  servidor, así que es el mismo en el iPhone, el iPad y el portátil. */
export function MenuOrder() {
  const order = usePreferences().data?.menu_order ?? [];
  const setPrefs = useSetPreferences();
  const areas = orderAreas(order);
  const custom = areas.some((area, i) => area !== AREAS[i]);

  const sensors = useSensors(
    // El asa no deja hacer scroll (touch-action: none), así que en el móvil
    // se arrastra al momento, sin tener que mantener pulsado.
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const ids = areas.map((a) => a.view);
    const next = arrayMove(ids, ids.indexOf(active.id as never), ids.indexOf(over.id as never));
    setPrefs.mutate({ menu_order: next });
  };

  return (
    <>
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragEnd={onDragEnd}
        modifiers={[restrictToVerticalAxis]}
      >
        <SortableContext items={areas.map((a) => a.view)} strategy={verticalListSortingStrategy}>
          <ul className="card divide-y divide-line !py-1">
            {areas.map((area) => (
              <AreaRow key={area.view} id={area.view} label={area.label} icon={area.icon} />
            ))}
          </ul>
        </SortableContext>
      </DndContext>
      <div className="mt-2 flex items-start justify-between gap-4 px-4">
        <p className="text-[13px] text-muted">Arrastra ≡ para cambiar el orden. Inicio va siempre arriba.</p>
        {custom && (
          <button
            onClick={() => setPrefs.mutate({ menu_order: [] })}
            className="shrink-0 text-[13px] text-accent active:opacity-60"
          >
            Restablecer
          </button>
        )}
      </div>
    </>
  );
}

function AreaRow({ id, label, icon }: { id: string; label: string; icon: React.ReactNode }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id,
  });
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn(
        "relative flex items-center gap-3 bg-surface py-3",
        isDragging && "z-10 -mx-3 rounded-xl px-3 shadow-lg ring-1 ring-line",
      )}
    >
      <span className="text-accent">{icon}</span>
      <span className="flex-1 text-[17px] text-ink">{label}</span>
      <button
        ref={setActivatorNodeRef}
        {...attributes}
        {...listeners}
        aria-label={`Mover ${label}`}
        className="-mr-1 grid size-9 cursor-grab touch-none place-items-center rounded-lg text-faint active:cursor-grabbing active:text-muted"
      >
        <GripIcon width={20} height={20} />
      </button>
    </li>
  );
}
