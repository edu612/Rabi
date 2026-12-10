import { useState } from "react";
import { createPortal } from "react-dom";
import {
	DndContext,
	DragOverlay,
	PointerSensor,
	useSensor,
	useSensors,
	useDroppable,
	useDraggable,
	pointerWithin,
	type CollisionDetection,
	type DragEndEvent
} from "@dnd-kit/core";
import {
	SortableContext,
	horizontalListSortingStrategy,
	useSortable,
	arrayMove
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
	CloudSun,
	BatteryFull,
	Cpu,
	MemoryStick,
	HardDrive,
	ArrowUpDown,
	X,
	ArrowLeftRight,
	ChevronLeft,
	ChevronRight,
	GripVertical
} from "lucide-react";
import type { ComponentType, SVGProps } from "react";
import type { WidgetConfig } from "../settings/types";
import { t, useTranslation } from "../i18n";

interface WidgetDef {
	id: string;
	labelKey: string;
	icon: ComponentType<SVGProps<SVGSVGElement> & { size?: number; strokeWidth?: number }>;
	color: string;
}

const WIDGET_DEFS: WidgetDef[] = [
	{ id: "weather", labelKey: "settings.widgets.weather", icon: CloudSun, color: "#60a5fa" },
	{ id: "battery", labelKey: "settings.widgets.battery", icon: BatteryFull, color: "#4ade80" },
	{ id: "cpu", labelKey: "settings.widgets.cpu", icon: Cpu, color: "#f97316" },
	{ id: "ram", labelKey: "settings.widgets.ram", icon: MemoryStick, color: "#a78bfa" },
	{ id: "disk", labelKey: "settings.widgets.disk", icon: HardDrive, color: "#38bdf8" },
	{ id: "net", labelKey: "settings.widgets.net", icon: ArrowUpDown, color: "#2dd4bf" }
];

type Side = keyof WidgetConfig;
const MAX_PER_ZONE = 2;
const widgetIds = new Set(WIDGET_DEFS.map(({ id }) => id));
const isWidget = (id: string) => widgetIds.has(id);
const getSide = (layout: WidgetConfig, id: string): Side | undefined =>
	layout.left.includes(id) ? "left" : layout.right.includes(id) ? "right" : undefined;

// The row contains its chips, so prefer the chip under the pointer over the row.
const widgetCollision: CollisionDetection = (args) => {
	const hovered = pointerWithin(args);
	const chip = hovered.find(({ id }) => isWidget(String(id)));
	return chip ? [chip] : hovered;
};

function place(layout: WidgetConfig, id: string, target: Side, overId?: string) {
	const source = getSide(layout, id);
	const chips = layout[target];
	const targetIndex = overId ? chips.indexOf(overId) : -1;
	if (source === target) {
		const from = chips.indexOf(id);
		const to = targetIndex === -1 ? chips.length - 1 : targetIndex;
		return from === to ? layout : { ...layout, [target]: arrayMove(chips, from, to) };
	}
	const next = { ...layout };
	if (source) next[source] = layout[source].filter((chip) => chip !== id);
	if (chips.length >= MAX_PER_ZONE) {
		if (targetIndex < 0) return layout;
		next[target] = chips.map((chip, idx) => idx === targetIndex ? id : chip);
		if (source) {
			next[source] = layout[source].map((chip) => chip === id ? chips[targetIndex] : chip);
		}
	} else {
		const at = targetIndex < 0 ? chips.length : targetIndex;
		next[target] = [...chips.slice(0, at), id, ...chips.slice(at)];
	}
	return next;
}

/* ── Draggable pool chip ── */
function PoolChip({ id, canAdd, onAdd }: { id: string; canAdd: boolean; onAdd: () => void }) {
	const def = WIDGET_DEFS.find((w) => w.id === id)!;
	useTranslation();
	const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id });
	const Icon = def.icon;
	return (
		<button
			type="button"
			ref={setNodeRef}
			data-widget={id}
			className={`widget-pill widget-pill--available ${isDragging ? "dragging" : ""}`}
			{...listeners}
			{...attributes}
			title={canAdd ? t("settings.widgets.addWidget", { name: t(def.labelKey) }) : t("settings.widgets.replaceHint")}
			onClick={onAdd}
		>
			<GripVertical size={12} aria-hidden="true" />
			<Icon size={12} strokeWidth={2} style={{ color: def.color }} />
			<span>{t(def.labelKey)}</span>
		</button>
	);
}

/* ── Sortable placed chip ── */
function SortablePlacedChip({
	id,
	idx,
	total,
	onSwap,
	onRemove,
	onMove
}: {
	id: string;
	idx: number;
	total: number;
	onSwap: (id: string) => void;
	onRemove: (id: string) => void;
	onMove: (id: string, dir: -1 | 1) => void;
}) {
	const def = WIDGET_DEFS.find((w) => w.id === id)!;
	useTranslation();
	const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging, isOver } = useSortable({
		id
	});

	const style = {
		transform: CSS.Transform.toString(transform),
		transition,
		opacity: isDragging ? 0.4 : 1,
		zIndex: isDragging ? 50 : ("auto" as const)
	};

	const Icon = def.icon;

	return (
		<div
			ref={setNodeRef}
			style={style}
			data-widget={id}
			className={`widget-pill widget-pill--placed ${isDragging ? "dragging" : ""} ${isOver && !isDragging ? "widget-pill--target" : ""}`}
		>
			<div ref={setActivatorNodeRef} {...attributes} {...listeners} className="widget-pill-drag-handle"
				aria-label={t("settings.widgets.dragWidget", { name: t(def.labelKey) })}>
				<GripVertical size={12} aria-hidden="true" />
				<Icon size={12} strokeWidth={2} style={{ color: def.color }} />
				<span>{t(def.labelKey)}</span>
			</div>
			<div className="widget-pill-btns">
				{idx > 0 && (
					<button type="button" className="widget-pill-btn" title={t("settings.widgets.moveEarlier")} onClick={() => onMove(id, -1)}>
						<ChevronLeft size={12} />
					</button>
				)}
				{idx < total - 1 && (
					<button type="button" className="widget-pill-btn" title={t("settings.widgets.moveLater")} onClick={() => onMove(id, 1)}>
						<ChevronRight size={12} />
					</button>
				)}
				<button type="button" className="widget-pill-btn" title={t("common.swapSide")} onClick={() => onSwap(id)}>
					<ArrowLeftRight size={12} />
				</button>
				<button
					type="button"
					className="widget-pill-btn widget-pill-btn--x"
					title={t("common.remove")}
					onClick={() => onRemove(id)}
				>
					<X size={12} />
				</button>
			</div>
		</div>
	);
}

/* ── Droppable zone ── */
function DropZone({
	id,
	side,
	items,
	onSwap,
	onRemove,
	onMove
}: {
	id: string;
	side: Side;
	items: string[];
	onSwap: (id: string) => void;
	onRemove: (id: string) => void;
	onMove: (id: string, dir: -1 | 1) => void;
}) {
	const { setNodeRef, isOver } = useDroppable({ id });
	useTranslation();
	return (
		<div
			ref={setNodeRef}
			data-side={side}
			className={`widget-config-zone ${isOver ? "widget-config-zone--over" : ""}`}
		>
			<span className="widget-config-side">
				{side === "left" ? t("common.left") : t("common.right")}
			</span>
			<div className="widget-config-chips">
				<SortableContext items={items} strategy={horizontalListSortingStrategy}>
					{items.length > 0 ? (
						items.map((itemId, i) => (
							<SortablePlacedChip
								key={itemId}
								id={itemId}
								idx={i}
								total={items.length}
								onSwap={onSwap}
								onRemove={onRemove}
								onMove={onMove}
							/>
						))
					) : (
						<span className="widget-config-empty">{t("common.dropHere")}</span>
					)}
				</SortableContext>
			</div>
		</div>
	);
}

/* ── Main component ── */
interface StatusWidgetConfigProps {
	value: WidgetConfig;
	onChange: (config: WidgetConfig) => void;
}

export function StatusWidgetConfig({ value, onChange }: StatusWidgetConfigProps) {
	useTranslation();
	const [activeId, setActiveId] = useState<string | null>(null);
	const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));
	const left = [...new Set(value.left.filter(isWidget))];
	const right = [...new Set(value.right.filter((id) => isWidget(id) && !left.includes(id)))];
	const config = { left, right };
	const pool = WIDGET_DEFS.filter(({ id }) => !getSide(config, id));
	const addSide = left.length < MAX_PER_ZONE ? "left" : right.length < MAX_PER_ZONE ? "right" : null;

	const moveWidget = (id: string, target: Side, overId?: string) => {
		const next = place(config, id, target, overId);
		if (next !== config) onChange(next);
	};

	const remove = (id: string) => {
		const side = getSide(config, id);
		if (side) onChange({ ...config, [side]: config[side].filter((item) => item !== id) });
	};

	const swapSide = (id: string) => {
		const target = getSide(config, id) === "left" ? "right" : "left";
		const chips = config[target];
		moveWidget(id, target, chips.length >= MAX_PER_ZONE ? chips[chips.length - 1] : undefined);
	};

	const moveInSide = (id: string, dir: -1 | 1) => {
		const side = getSide(config, id);
		if (!side) return;
		const target = config[side][config[side].indexOf(id) + dir];
		if (target) moveWidget(id, side, target);
	};

	const handleDragEnd = ({ active, over }: DragEndEvent) => {
		setActiveId(null);
		const id = String(active.id);
		if (!over || !isWidget(id)) return;
		const overId = String(over.id);
		const side = overId === "zone-left" ? "left" : overId === "zone-right" ? "right" : getSide(config, overId);
		if (side) moveWidget(id, side, overId);
	};

	const activeDef = WIDGET_DEFS.find((widget) => widget.id === activeId);

	return (
		<DndContext
			sensors={sensors}
			collisionDetection={widgetCollision}
			onDragStart={({ active }) => setActiveId(String(active.id))}
			onDragCancel={() => setActiveId(null)}
			onDragEnd={handleDragEnd}
		>
			<div className="widget-config">
				<DropZone id="zone-left" side="left" items={left} onSwap={swapSide} onRemove={remove} onMove={moveInSide} />
				<DropZone id="zone-right" side="right" items={right} onSwap={swapSide} onRemove={remove} onMove={moveInSide} />
				{pool.length > 0 && (
					<div className="widget-config-pool">
						<span className="widget-config-side">{t("settings.widgets.availableWidgets")}</span>
						<div className="widget-config-pool-chips">
							{pool.map(({ id }) => (
								<PoolChip key={id} id={id} canAdd={addSide !== null}
									onAdd={() => { if (addSide) moveWidget(id, addSide); }} />
							))}
						</div>
					</div>
				)}
			</div>
			{createPortal(<DragOverlay dropAnimation={null}>
				{activeDef && (
					<div className="widget-pill widget-pill--dragging" aria-hidden="true">
						<GripVertical size={12} />
						<activeDef.icon size={12} strokeWidth={2} style={{ color: activeDef.color }} />
						<span>{t(activeDef.labelKey)}</span>
					</div>
				)}
			</DragOverlay>, document.body)}
		</DndContext>
	);
}
