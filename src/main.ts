import {
	App,
	Notice,
	Plugin,
	PluginSettingTab,
	Setting,
	SettingDefinitionItem,
	WorkspaceLeaf,
} from "obsidian";

type RulerUnit = "unit" | "px";
type AngleDisplayMode = "goniometric" | "flat180";
type RoughnessMode = "architect" | "artist" | "cartoonist" | "inherit";
type ThemePreference = "auto" | "light" | "dark";

interface AppleRulerSettings {
	unit: RulerUnit;
	angleMode: AngleDisplayMode;
	angleSnapEnabled: boolean;
	angleSnapIncrement: number;
	angleSnapStrength: number;
	edgeSnapDistance: number;
	rulerThickness: number;
	rulerOpacity: number;
	penOnlyDraw: boolean;
	showLiveLength: boolean;
	showAngleDial: boolean;
	showInExcalidrawToolbar: boolean;
	roughnessMode: RoughnessMode;
	rememberPosition: boolean;
	themePreference: ThemePreference;
}

const DEFAULT_SETTINGS: AppleRulerSettings = {
	unit: "unit",
	angleMode: "goniometric",
	angleSnapEnabled: true,
	angleSnapIncrement: 15,
	angleSnapStrength: 3.5,
	edgeSnapDistance: 26,
	rulerThickness: 68,
	rulerOpacity: 0.86,
	penOnlyDraw: false,
	showLiveLength: true,
	showAngleDial: true,
	showInExcalidrawToolbar: true,
	roughnessMode: "architect",
	rememberPosition: true,
	themePreference: "auto",
};

interface ExcalidrawAppState {
	scrollX?: number;
	scrollY?: number;
	offsetLeft?: number;
	offsetTop?: number;
	zoom?: { value: number };
	gridSize?: number | null;
	gridStep?: number;
	theme?: "light" | "dark";
	currentItemStrokeColor?: string;
	currentItemStrokeWidth?: number;
	currentItemStrokeStyle?: string;
	currentItemRoughness?: number;
	currentItemOpacity?: number;
}

interface ExcalidrawAutomateAPI {
	reset: () => void;
	setView: (view: unknown) => void;
	getExcalidrawAPI: () => { getAppState: () => ExcalidrawAppState } | null;
	style: {
		strokeColor: string;
		strokeWidth: number;
		strokeStyle: string;
		roughness: number;
		opacity: number;
	};
	addLine: (points: Array<[number, number]>) => string;
	addElementsToView: (
		repositionToCursor?: boolean,
		save?: boolean,
		newElementsOnTop?: boolean,
		shouldCaptureUpdate?: boolean
	) => Promise<boolean>;
}

interface Point {
	x: number;
	y: number;
}

interface RulerPose {
	cx: number;
	cy: number;
	angleDeg: number;
}

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;
const RULER_LENGTH = 2600;
const STORAGE_KEY = "excalidraw-apple-ruler-pose-v1";
const ANGLE_PRESETS_GONIOMETRIC = [0, 15, 30, 45, 60, 75, 90, -15, -30, -45];
const ANGLE_PRESETS_FLAT180 = [180, 165, 150, 135, 90, 45, 195, 210, 225, 270];
const TOOLBAR_BTN_CLASS = "excalidraw-apple-ruler-toolbar-btn";

function wrap360(deg: number): number {
	const m = deg % 360;
	const normalized = m < 0 ? m + 360 : m;
	return normalized === 360 || normalized === 0 ? 0 : normalized;
}

function wrapSigned180(deg: number): number {
	let d = wrap360(deg);
	if (d > 180) d -= 360;
	return d === 0 ? 0 : d;
}

function poseDegToRawDisplayAngle(poseAngleDeg: number, mode: AngleDisplayMode): number {
	return mode === "flat180" ? 180 - poseAngleDeg : -poseAngleDeg;
}

function formatDisplayAngle(poseAngleDeg: number, mode: AngleDisplayMode): number {
	if (mode === "flat180") {
		const rounded = Math.round(wrap360(180 - poseAngleDeg)) % 360;
		return rounded === 0 ? 0 : rounded;
	}
	const rounded = Math.round(wrapSigned180(-poseAngleDeg));
	if (rounded === -180) return 180;
	return rounded === 0 ? 0 : rounded;
}

function displayAngleToPoseDeg(displayDeg: number, mode: AngleDisplayMode): number {
	if (mode === "flat180") {
		const normalized = wrap360(displayDeg);
		return wrapSigned180(180 - normalized);
	}
	const normalized = wrapSigned180(displayDeg);
	return normalized === 0 ? 0 : -normalized;
}

function sanitizeAngleSnapIncrement(value: number): number | null {
	if (!Number.isFinite(value) || value <= 0 || value > 180) {
		return null;
	}
	return Math.round(value * 100) / 100;
}

function createRulerSvgIcon(): SVGSVGElement {
	const svg = createSvg("svg", {
		attr: {
			viewBox: "0 0 24 24",
			width: "18",
			height: "18",
			fill: "none",
			stroke: "currentColor",
			"stroke-width": "1.8",
			"stroke-linecap": "round",
			"stroke-linejoin": "round",
		},
	});

	const paths = [
		"M21.3 15.3a2.4 2.4 0 0 1 0 3.4l-2.6 2.6a2.4 2.4 0 0 1-3.4 0L2.7 8.7a2.41 2.41 0 0 1 0-3.4l2.6-2.6a2.41 2.41 0 0 1 3.4 0Z",
		"m14.5 12.5 2-2",
		"m11.5 9.5 2-2",
		"m8.5 6.5 2-2",
		"m17.5 15.5 2-2",
	];
	for (const d of paths) {
		svg.createSvg("path", { attr: { d } });
	}
	return svg;
}

class RulerOverlayController {
	private hostEl: HTMLDivElement;
	private container: HTMLElement;
	private targetView: unknown;
	private ea: ExcalidrawAutomateAPI;
	private settings: AppleRulerSettings;
	private pose: RulerPose;
	private activeTouches = new Map<number, Point>();
	private gestureStart:
		| { mode: "drag"; startPt: Point; startPose: RulerPose }
		| { mode: "rotate"; mid: Point; angle: number; startPose: RulerPose }
		| null = null;
	private activeStroke: {
		pointerId: number;
		edge: "top" | "bottom";
		startPt: Point;
		endPt: Point;
		strokeColor: string;
		strokeWidth: number;
		strokeStyle: string;
		opacity: number;
		roughness: number;
		visualWidth: number;
	} | null = null;

	private assemblyEl: HTMLDivElement;
	private bodyEl: HTMLDivElement;
	private dialBtn: HTMLButtonElement;
	private resetAngleBtn: HTMLButtonElement;
	private anglePopoverEl: HTMLDivElement | null = null;
	private ticksCanvas: HTMLCanvasElement;
	private previewSvg: SVGSVGElement;
	private previewLine: SVGLineElement;
	private lengthLabel: HTMLDivElement;
	private addedRelativePosition = false;
	private syncIntervalId: number | null = null;
	private lastTickSignature = "";
	private wheelRawAngleDeg = 0;

	// Capture-phase pinch/zoom guards so rotating the ruler with 2 fingers never zooms Excalidraw or iPadOS Safari
	private boundBlockContainerTouch: (e: Event) => void;
	private boundBlockContainerWheel: (e: WheelEvent) => void;

	constructor(
		container: HTMLElement,
		targetView: unknown,
		ea: ExcalidrawAutomateAPI,
		settings: AppleRulerSettings,
		private onClose: () => void
	) {
		this.container = container;
		this.targetView = targetView;
		this.ea = ea;
		this.settings = settings;

		const rect = container.getBoundingClientRect();
		this.pose = { cx: rect.width / 2, cy: rect.height / 2, angleDeg: 0 };

		if (settings.rememberPosition) {
			try {
				const saved = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || "null") as Partial<RulerPose> | null;
				if (saved && Number.isFinite(saved.cx) && Number.isFinite(saved.cy)) {
					this.pose.cx = Math.max(40, Math.min(rect.width - 40, saved.cx as number));
					this.pose.cy = Math.max(40, Math.min(rect.height - 40, saved.cy as number));
					this.pose.angleDeg = Number.isFinite(saved.angleDeg) ? (saved.angleDeg as number) : 0;
				}
			} catch {
				// Ignore corrupted local storage state
			}
		}
		this.wheelRawAngleDeg = this.pose.angleDeg;

		this.hostEl = createDiv({ cls: "excalidraw-apple-ruler-host" });

		this.previewSvg = this.hostEl.createSvg("svg", {
			cls: "excalidraw-apple-ruler-preview",
		});
		this.previewLine = this.previewSvg.createSvg("line", {
			cls: "is-hidden",
			attr: { "stroke-linecap": "round" },
		});

		this.lengthLabel = this.hostEl.createDiv({
			cls: ["excalidraw-apple-ruler-length", "is-hidden"],
		});

		this.assemblyEl = this.hostEl.createDiv({ cls: "excalidraw-apple-ruler-assembly" });
		this.assemblyEl.setCssProps({
			width: `${RULER_LENGTH}px`,
			height: `${settings.rulerThickness + settings.edgeSnapDistance * 2}px`,
		});

		const topEdgeZone = this.createEdgeZone("top");
		const bottomEdgeZone = this.createEdgeZone("bottom");

		this.bodyEl = this.assemblyEl.createDiv({ cls: "excalidraw-apple-ruler-body" });
		this.bodyEl.setCssProps({
			top: `${settings.edgeSnapDistance}px`,
			height: `${settings.rulerThickness}px`,
		});

		this.ticksCanvas = this.bodyEl.createEl("canvas", { cls: "excalidraw-apple-ruler-ticks" });
		this.ticksCanvas.width = RULER_LENGTH;
		this.ticksCanvas.height = settings.rulerThickness;

		// Clickable central angle dial (opens exact angle selector popover)
		this.dialBtn = this.bodyEl.createEl("button", {
			cls: "excalidraw-apple-ruler-dial",
			attr: { type: "button", title: "Tap to select an exact angle" },
		});
		if (!settings.showAngleDial) {
			this.dialBtn.addClass("is-hidden");
		}
		let dialTapStart: { pointerId: number; x: number; y: number } | null = null;
		let suppressDialClickUntil = 0;

		this.dialBtn.addEventListener(
			"touchstart",
			(e) => {
				if (e.touches.length <= 1) {
					e.stopPropagation();
				}
			},
			{ passive: true }
		);
		this.dialBtn.addEventListener(
			"touchend",
			(e) => {
				e.stopPropagation();
			},
			{ passive: true }
		);
		this.dialBtn.addEventListener("pointerdown", (e) => {
			e.stopPropagation();
			dialTapStart = { pointerId: e.pointerId, x: e.clientX, y: e.clientY };
		});
		this.dialBtn.addEventListener("pointerup", (e) => {
			e.stopPropagation();
			if (dialTapStart && dialTapStart.pointerId === e.pointerId) {
				const moved = Math.hypot(e.clientX - dialTapStart.x, e.clientY - dialTapStart.y);
				dialTapStart = null;
				if (moved <= 16) {
					suppressDialClickUntil = Date.now() + 450;
					e.preventDefault();
					this.toggleAnglePopover();
				}
			}
		});
		this.dialBtn.addEventListener("pointercancel", () => {
			dialTapStart = null;
		});
		this.dialBtn.addEventListener("click", (e) => {
			e.stopPropagation();
			if (Date.now() < suppressDialClickUntil) return;
			this.toggleAnglePopover();
		});

		const quickBar = this.hostEl.createDiv({ cls: "excalidraw-apple-ruler-quickbar" });
		this.resetAngleBtn = this.makeQuickButton(
			quickBar,
			this.getFlatAngleLabel(),
			() => {
				this.pose.angleDeg = 0;
				this.wheelRawAngleDeg = 0;
				this.closeAnglePopover();
				this.updatePose(true);
			}
		);
		this.makeQuickButton(quickBar, "Center", () => {
			const r = this.container.getBoundingClientRect();
			this.pose.cx = r.width / 2;
			this.pose.cy = r.height / 2;
			this.updatePose(false);
		});
		this.makeQuickButton(quickBar, "Close", () => {
			this.onClose();
		});

		this.assemblyEl.appendChild(topEdgeZone);
		this.assemblyEl.appendChild(bottomEdgeZone);
		this.assemblyEl.appendChild(this.bodyEl);

		this.bindEdgeEvents(topEdgeZone, "top");
		this.bindEdgeEvents(bottomEdgeZone, "bottom");
		this.bindBodyEvents();

		// Capture-phase pinch-zoom blocker on Excalidraw container while rotating the ruler
		this.boundBlockContainerTouch = (e: Event) => {
			const target = e.target as HTMLElement | null;
			if (target?.closest?.(".excalidraw-apple-ruler-angle-popover")) {
				return;
			}
			if (this.activeTouches.size > 0) {
				e.preventDefault();
				e.stopImmediatePropagation();
			}
		};
		this.boundBlockContainerWheel = (e: WheelEvent) => {
			if (this.activeTouches.size > 0 && e.ctrlKey) {
				e.preventDefault();
				e.stopImmediatePropagation();
			}
		};

		this.container.addEventListener("touchstart", this.boundBlockContainerTouch, {
			capture: true,
			passive: false,
		});
		this.container.addEventListener("touchmove", this.boundBlockContainerTouch, {
			capture: true,
			passive: false,
		});
		this.container.addEventListener("gesturestart", this.boundBlockContainerTouch, {
			capture: true,
			passive: false,
		});
		this.container.addEventListener("gesturechange", this.boundBlockContainerTouch, {
			capture: true,
			passive: false,
		});
		this.container.addEventListener("gestureend", this.boundBlockContainerTouch, {
			capture: true,
			passive: false,
		});
		this.container.addEventListener("wheel", this.boundBlockContainerWheel, {
			capture: true,
			passive: false,
		});

		if (window.getComputedStyle(this.container).position === "static") {
			this.container.addClass("excalidraw-apple-ruler-container-relative");
			this.addedRelativePosition = true;
		}
		this.container.appendChild(this.hostEl);
		this.drawTicks();
		this.updatePose(false);
		this.syncIntervalId = window.setInterval(() => {
			this.syncCanvasScale();
		}, 180);
	}

	private getFlatAngleLabel(): string {
		return this.settings.angleMode === "flat180" ? "180°" : "0°";
	}

	public refreshSettings(): void {
		this.dialBtn.toggleClass("is-hidden", !this.settings.showAngleDial);
		this.resetAngleBtn.setText(this.getFlatAngleLabel());
		this.closeAnglePopover();
		this.lastTickSignature = "";
		this.drawTicks();
		this.updatePose(false);
	}

	public destroy(): void {
		if (this.syncIntervalId !== null) {
			window.clearInterval(this.syncIntervalId);
			this.syncIntervalId = null;
		}
		this.closeAnglePopover();
		this.container.removeEventListener("touchstart", this.boundBlockContainerTouch, true);
		this.container.removeEventListener("touchmove", this.boundBlockContainerTouch, true);
		this.container.removeEventListener("gesturestart", this.boundBlockContainerTouch, true);
		this.container.removeEventListener("gesturechange", this.boundBlockContainerTouch, true);
		this.container.removeEventListener("gestureend", this.boundBlockContainerTouch, true);
		this.container.removeEventListener("wheel", this.boundBlockContainerWheel, true);
		if (this.addedRelativePosition) {
			this.container.removeClass("excalidraw-apple-ruler-container-relative");
		}
		this.hostEl.remove();
	}

	private closeAnglePopover(): void {
		if (this.anglePopoverEl) {
			this.anglePopoverEl.remove();
			this.anglePopoverEl = null;
		}
	}

	private toggleAnglePopover(): void {
		if (this.anglePopoverEl) {
			this.closeAnglePopover();
			return;
		}

		const rect = this.container.getBoundingClientRect();
		const popover = this.hostEl.createDiv({ cls: "excalidraw-apple-ruler-angle-popover" });
		const popoverWidth = 248;
		const popoverHeight = 204;
		const maxLeft = Math.max(12, rect.width - popoverWidth - 12);
		const left = Math.max(12, Math.min(maxLeft, this.pose.cx - popoverWidth / 2));
		const preferAbove = this.pose.cy > rect.height * 0.58;
		const rawTop = preferAbove
			? this.pose.cy - this.settings.rulerThickness / 2 - popoverHeight - 12
			: this.pose.cy + this.settings.rulerThickness / 2 + 14;
		const maxTop = Math.max(12, rect.height - popoverHeight - 12);
		const top = Math.max(12, Math.min(maxTop, rawTop));
		popover.setCssProps({
			left: `${left}px`,
			top: `${top}px`,
		});

		const stopBubble = (e: Event) => e.stopPropagation();
		popover.addEventListener("pointerdown", stopBubble);
		popover.addEventListener("pointerup", stopBubble);
		popover.addEventListener("mousedown", stopBubble);
		popover.addEventListener("mouseup", stopBubble);
		popover.addEventListener("click", stopBubble);
		popover.addEventListener("touchstart", stopBubble, { passive: true });
		popover.addEventListener("touchend", stopBubble, { passive: true });

		const header = popover.createDiv({ cls: "excalidraw-apple-ruler-popover-header" });
		header.createSpan({ text: "Select angle" });
		const closeBtn = header.createEl("button", {
			text: "×",
			cls: "excalidraw-apple-ruler-popover-close",
			attr: { type: "button", "aria-label": "Close angle selector" },
		});
		closeBtn.addEventListener("click", (e) => {
			e.stopPropagation();
			this.closeAnglePopover();
		});

		const grid = popover.createDiv({ cls: "excalidraw-apple-ruler-angle-grid" });
		const currentDisplay = formatDisplayAngle(this.pose.angleDeg, this.settings.angleMode);
		const presets =
			this.settings.angleMode === "flat180"
				? ANGLE_PRESETS_FLAT180
				: ANGLE_PRESETS_GONIOMETRIC;
		for (const deg of presets) {
			const presetBtn = grid.createEl("button", {
				text: `${deg}°`,
				cls: "excalidraw-apple-ruler-angle-preset",
				attr: { type: "button" },
			});
			if (Math.abs(currentDisplay - deg) < 0.5) {
				presetBtn.addClass("is-active");
			}
			presetBtn.addEventListener("click", (e) => {
				e.stopPropagation();
				this.pose.angleDeg = displayAngleToPoseDeg(deg, this.settings.angleMode);
				this.wheelRawAngleDeg = this.pose.angleDeg;
				this.updatePose(true);
				this.closeAnglePopover();
			});
		}

		const form = popover.createEl("form", { cls: "excalidraw-apple-ruler-angle-form" });
		const input = form.createEl("input", {
			cls: "excalidraw-apple-ruler-angle-input",
			attr: {
				type: "text",
				inputmode: "text",
				autocomplete: "off",
				autocorrect: "off",
				spellcheck: "false",
				value: String(currentDisplay),
				placeholder:
					this.settings.angleMode === "flat180"
						? "e.g. 180, 90, 400"
						: "e.g. 45, -30, 400",
				"aria-label": "Custom angle in degrees",
			},
		});
		input.addEventListener("keydown", (e) => {
			e.stopPropagation();
			if (e.key === "Escape") {
				e.preventDefault();
				input.blur();
				this.closeAnglePopover();
			}
		});
		input.addEventListener("keyup", (e) => e.stopPropagation());
		form.createEl("button", {
			text: "Apply",
			cls: "excalidraw-apple-ruler-angle-apply",
			attr: { type: "submit" },
		});
		form.addEventListener("submit", (e) => {
			e.preventDefault();
			e.stopPropagation();
			const raw = input.value.trim().replace(",", ".").replace("°", "");
			if (!raw) return;
			const val = Number(raw);
			if (Number.isFinite(val)) {
				this.pose.angleDeg = displayAngleToPoseDeg(val, this.settings.angleMode);
				this.wheelRawAngleDeg = this.pose.angleDeg;
				this.updatePose(true);
				input.blur();
				this.closeAnglePopover();
			}
		});

		this.anglePopoverEl = popover;
	}

	private makeQuickButton(
		parent: HTMLElement,
		label: string,
		onClick: () => void
	): HTMLButtonElement {
		const btn = parent.createEl("button", {
			text: label,
			cls: "excalidraw-apple-ruler-btn",
			attr: { type: "button" },
		});
		btn.addEventListener("touchstart", (e) => e.stopPropagation(), { passive: true });
		btn.addEventListener("pointerdown", (e) => e.stopPropagation());
		btn.addEventListener("click", (e) => {
			e.stopPropagation();
			onClick();
		});
		return btn;
	}

	private createEdgeZone(edge: "top" | "bottom"): HTMLDivElement {
		const zone = createDiv({
			cls: [
				"excalidraw-apple-ruler-edge",
				edge === "top"
					? "excalidraw-apple-ruler-edge-top"
					: "excalidraw-apple-ruler-edge-bottom",
			],
		});
		zone.setCssProps({
			height: `${this.settings.edgeSnapDistance + 12}px`,
		});
		return zone;
	}

	private isDarkTheme(): boolean {
		if (this.settings.themePreference === "dark") return true;
		if (this.settings.themePreference === "light") return false;
		const appState = this.ea.getExcalidrawAPI()?.getAppState();
		if (appState?.theme) return appState.theme === "dark";
		return document.body.classList.contains("theme-dark");
	}

	private snapAngle(rawPoseDeg: number): { angle: number; snapped: boolean } {
		if (!this.settings.angleSnapEnabled) {
			return { angle: rawPoseDeg, snapped: false };
		}
		const inc = this.settings.angleSnapIncrement;
		if (!Number.isFinite(inc) || inc <= 0) {
			return { angle: rawPoseDeg, snapped: false };
		}
		const rawDisplay = poseDegToRawDisplayAngle(rawPoseDeg, this.settings.angleMode);
		const nearestDisplay = Math.round(rawDisplay / inc) * inc;
		const effectiveStrength = Math.min(this.settings.angleSnapStrength, inc * 0.45);
		if (Math.abs(rawDisplay - nearestDisplay) <= effectiveStrength) {
			return { angle: rawPoseDeg + (rawDisplay - nearestDisplay), snapped: true };
		}
		return { angle: rawPoseDeg, snapped: false };
	}

	private getGridMetrics(): { zoom: number; gridSize: number; gridStep: number; unitScreenPx: number } {
		const appState = this.ea.getExcalidrawAPI()?.getAppState();
		const zoom = appState?.zoom?.value && appState.zoom.value > 0 ? appState.zoom.value : 1;
		const gridSize =
			typeof appState?.gridSize === "number" && appState.gridSize > 0 ? appState.gridSize : 20;
		const gridStep =
			typeof appState?.gridStep === "number" && appState.gridStep > 1
				? Math.round(appState.gridStep)
				: 5;
		return {
			zoom,
			gridSize,
			gridStep,
			unitScreenPx: gridSize * zoom,
		};
	}

	private syncCanvasScale(): void {
		const dark = this.isDarkTheme();
		const { zoom, gridSize, gridStep } = this.getGridMetrics();
		const sig = `${this.settings.unit}|${dark ? 1 : 0}|${this.settings.rulerOpacity}|${zoom.toFixed(4)}|${gridSize}|${gridStep}`;
		if (sig !== this.lastTickSignature) {
			this.drawTicks();
		}
	}

	private formatLength(px: number): string {
		if (this.settings.unit === "unit") {
			const { unitScreenPx } = this.getGridMetrics();
			return `${(px / unitScreenPx).toFixed(1)} Unit`;
		}
		return `${Math.round(px)} px`;
	}

	private drawTicks(): void {
		const dark = this.isDarkTheme();
		const { zoom, gridSize, gridStep, unitScreenPx } = this.getGridMetrics();
		this.lastTickSignature = `${this.settings.unit}|${dark ? 1 : 0}|${this.settings.rulerOpacity}|${zoom.toFixed(4)}|${gridSize}|${gridStep}`;

		this.hostEl.toggleClass("is-dark-ruler", dark);
		this.bodyEl.setCssProps({ opacity: String(this.settings.rulerOpacity) });

		const ctx = this.ticksCanvas.getContext("2d");
		if (!ctx) return;
		ctx.clearRect(0, 0, RULER_LENGTH, this.settings.rulerThickness);

		const tickMajor = dark ? "rgba(226, 232, 240, 0.88)" : "rgba(30, 41, 59, 0.8)";
		const tickMinor = dark ? "rgba(148, 163, 184, 0.45)" : "rgba(100, 116, 139, 0.45)";

		let stepPx: number;
		let majorEvery: number;
		let midEvery: number;
		let minorHeight = 6;

		if (this.settings.unit === "unit") {
			if (unitScreenPx >= 32) {
				// Zoomed in: half-unit sub-ticks, 1-Unit medium ticks, major ticks on Excalidraw big grid lines
				stepPx = unitScreenPx / 2;
				midEvery = 2;
				majorEvery = gridStep * 2;
			} else if (unitScreenPx >= 6) {
				// Standard zoom: 1 tick per small Excalidraw grid cell, major tick every big grid square
				stepPx = unitScreenPx;
				midEvery = gridStep;
				majorEvery = gridStep;
				minorHeight = 9;
			} else {
				// Far zoomed out: group ticks by big grid squares so marks remain legible
				let groupUnits = gridStep;
				while (unitScreenPx * groupUnits < 6) {
					groupUnits *= 2;
				}
				stepPx = unitScreenPx * groupUnits;
				midEvery = 5;
				majorEvery = 5;
				minorHeight = 8;
			}
		} else {
			stepPx = 10;
			majorEvery = 10;
			midEvery = 5;
		}

		const center = RULER_LENGTH / 2;
		const maxSteps = Math.floor(center / stepPx);

		for (let i = -maxSteps; i <= maxSteps; i++) {
			const x = center + i * stepPx;
			const absI = Math.abs(i);
			const isMajor = absI % majorEvery === 0;
			const isMid = !isMajor && absI % midEvery === 0;
			const h = isMajor ? 15 : isMid ? 10 : minorHeight;

			ctx.strokeStyle = isMajor ? tickMajor : tickMinor;
			ctx.lineWidth = isMajor ? 1.25 : 0.9;

			ctx.beginPath();
			ctx.moveTo(x, 0);
			ctx.lineTo(x, h);
			ctx.stroke();

			ctx.beginPath();
			ctx.moveTo(x, this.settings.rulerThickness);
			ctx.lineTo(x, this.settings.rulerThickness - h);
			ctx.stroke();
		}
	}

	private updatePose(snapped: boolean): void {
		const totalH = this.settings.rulerThickness + this.settings.edgeSnapDistance * 2;
		this.assemblyEl.setCssProps({
			transform: `translate(${this.pose.cx - RULER_LENGTH / 2}px, ${
				this.pose.cy - totalH / 2
			}px) rotate(${this.pose.angleDeg}deg)`,
		});

		this.dialBtn.setText(`${formatDisplayAngle(this.pose.angleDeg, this.settings.angleMode)}°`);
		this.dialBtn.setCssProps({
			transform: `translate(-50%, -50%) rotate(${-this.pose.angleDeg}deg)`,
		});
		this.dialBtn.toggleClass("is-snapped", snapped);

		if (this.settings.rememberPosition) {
			try {
				window.localStorage.setItem(STORAGE_KEY, JSON.stringify(this.pose));
			} catch {
				// Ignore storage quota errors
			}
		}
	}

	private clientToLocal(clientX: number, clientY: number): Point {
		const r = this.container.getBoundingClientRect();
		return { x: clientX - r.left, y: clientY - r.top };
	}

	private projectToEdge(pt: Point, edge: "top" | "bottom", strokeWidth: number): Point {
		const dx = pt.x - this.pose.cx;
		const dy = pt.y - this.pose.cy;
		const rad = -this.pose.angleDeg * DEG_TO_RAD;
		const along = dx * Math.cos(rad) - dy * Math.sin(rad);
		const halfH = this.settings.rulerThickness / 2;
		const offset = strokeWidth * 0.5 + 0.5;
		const perp = edge === "top" ? -(halfH + offset) : halfH + offset;
		const invRad = this.pose.angleDeg * DEG_TO_RAD;
		return {
			x: this.pose.cx + along * Math.cos(invRad) - perp * Math.sin(invRad),
			y: this.pose.cy + along * Math.sin(invRad) + perp * Math.cos(invRad),
		};
	}

	private hostToExcalidrawScene(hostPt: Point): Point {
		const appState = this.ea.getExcalidrawAPI()?.getAppState() ?? {};
		const rectNow = this.container.getBoundingClientRect();
		const zoom = appState.zoom?.value || 1;
		const clientX = rectNow.left + hostPt.x;
		const clientY = rectNow.top + hostPt.y;
		const offsetLeft = typeof appState.offsetLeft === "number" ? appState.offsetLeft : rectNow.left;
		const offsetTop = typeof appState.offsetTop === "number" ? appState.offsetTop : rectNow.top;
		return {
			x: (clientX - offsetLeft) / zoom - (appState.scrollX || 0),
			y: (clientY - offsetTop) / zoom - (appState.scrollY || 0),
		};
	}

	private canDrawWithPointer(e: PointerEvent): boolean {
		if (e.pointerType === "pen") return true;
		if (this.settings.penOnlyDraw) return false;
		return e.pointerType === "mouse";
	}

	private resolveRoughness(appState: ExcalidrawAppState): number {
		if (this.settings.roughnessMode === "architect") return 0;
		if (this.settings.roughnessMode === "artist") return 1;
		if (this.settings.roughnessMode === "cartoonist") return 2;
		return appState.currentItemRoughness ?? 1;
	}

	private startStroke(e: PointerEvent, edge: "top" | "bottom"): void {
		e.stopPropagation();
		e.preventDefault();
		this.closeAnglePopover();
		(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);

		const appState = this.ea.getExcalidrawAPI()?.getAppState() ?? {};
		const isExcalidrawDark = appState.theme
			? appState.theme === "dark"
			: this.container.classList.contains("theme--dark");
		this.previewSvg.classList.toggle("is-excalidraw-dark", isExcalidrawDark);
		const strokeColor = appState.currentItemStrokeColor || "#1e1e1e";
		const strokeWidth = appState.currentItemStrokeWidth || 2;
		const zoom = appState.zoom?.value || 1;
		const visualWidth = Math.max(1.5, strokeWidth * zoom);

		const hostPt = this.clientToLocal(e.clientX, e.clientY);
		const startPt = this.projectToEdge(hostPt, edge, visualWidth);

		this.activeStroke = {
			pointerId: e.pointerId,
			edge,
			startPt,
			endPt: startPt,
			strokeColor,
			strokeWidth,
			strokeStyle: appState.currentItemStrokeStyle || "solid",
			opacity: appState.currentItemOpacity ?? 100,
			roughness: this.resolveRoughness(appState),
			visualWidth,
		};

		this.previewLine.setAttribute("x1", String(startPt.x));
		this.previewLine.setAttribute("y1", String(startPt.y));
		this.previewLine.setAttribute("x2", String(startPt.x));
		this.previewLine.setAttribute("y2", String(startPt.y));
		this.previewLine.setAttribute("stroke", strokeColor);
		this.previewLine.setAttribute("stroke-width", String(visualWidth));
		this.previewLine.setAttribute("stroke-opacity", String(this.activeStroke.opacity / 100));
		this.previewLine.classList.remove("is-hidden");
	}

	private moveStroke(e: PointerEvent): void {
		if (!this.activeStroke || e.pointerId !== this.activeStroke.pointerId) return;
		e.stopPropagation();
		e.preventDefault();

		const hostPt = this.clientToLocal(e.clientX, e.clientY);
		const projected = this.projectToEdge(hostPt, this.activeStroke.edge, this.activeStroke.visualWidth);
		this.activeStroke.endPt = projected;

		this.previewLine.setAttribute("x2", String(projected.x));
		this.previewLine.setAttribute("y2", String(projected.y));

		if (this.settings.showLiveLength) {
			const dist = Math.hypot(
				projected.x - this.activeStroke.startPt.x,
				projected.y - this.activeStroke.startPt.y
			);
			this.lengthLabel.setText(this.formatLength(dist));
			this.lengthLabel.setCssProps({
				left: `${projected.x}px`,
				top: `${projected.y}px`,
			});
			this.lengthLabel.toggleClass("is-hidden", dist <= 6);
		}
	}

	private async finishStroke(e: PointerEvent): Promise<void> {
		if (!this.activeStroke || e.pointerId !== this.activeStroke.pointerId) return;
		e.stopPropagation();

		const finished = this.activeStroke;
		this.activeStroke = null;
		this.previewLine.classList.add("is-hidden");
		this.lengthLabel.addClass("is-hidden");

		const dist = Math.hypot(
			finished.endPt.x - finished.startPt.x,
			finished.endPt.y - finished.startPt.y
		);
		if (dist < 3) return;

		try {
			const sceneStart = this.hostToExcalidrawScene(finished.startPt);
			const sceneEnd = this.hostToExcalidrawScene(finished.endPt);

			this.ea.reset();
			this.ea.setView(this.targetView);
			this.ea.style.strokeColor = finished.strokeColor;
			this.ea.style.strokeWidth = finished.strokeWidth;
			this.ea.style.strokeStyle = finished.strokeStyle;
			this.ea.style.roughness = finished.roughness;
			this.ea.style.opacity = finished.opacity;

			this.ea.addLine([
				[sceneStart.x, sceneStart.y],
				[sceneEnd.x, sceneEnd.y],
			]);
			await this.ea.addElementsToView(false, false, false, false);
		} catch {
			new Notice("Could not add ruler line to Excalidraw view.");
		}
	}

	private snapshotGesture(): void {
		const pts = Array.from(this.activeTouches.values());
		if (pts.length === 1) {
			this.gestureStart = {
				mode: "drag",
				startPt: { ...pts[0] },
				startPose: { ...this.pose },
			};
		} else if (pts.length >= 2) {
			const [p1, p2] = pts;
			this.gestureStart = {
				mode: "rotate",
				mid: { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 },
				angle: Math.atan2(p2.y - p1.y, p2.x - p1.x) * RAD_TO_DEG,
				startPose: { ...this.pose },
			};
		} else {
			this.gestureStart = null;
		}
	}

	private handleTouchMove(e: PointerEvent): void {
		e.stopPropagation();
		e.preventDefault();
		this.activeTouches.set(e.pointerId, this.clientToLocal(e.clientX, e.clientY));
		if (!this.gestureStart) return;

		const pts = Array.from(this.activeTouches.values());
		if (this.gestureStart.mode === "drag" && pts.length === 1) {
			this.pose.cx = this.gestureStart.startPose.cx + (pts[0].x - this.gestureStart.startPt.x);
			this.pose.cy = this.gestureStart.startPose.cy + (pts[0].y - this.gestureStart.startPt.y);
			this.updatePose(false);
		} else if (this.gestureStart.mode === "rotate" && pts.length >= 2) {
			const midNow = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
			const angleNow = Math.atan2(pts[1].y - pts[0].y, pts[1].x - pts[0].x) * RAD_TO_DEG;
			const rawAngle = this.gestureStart.startPose.angleDeg + (angleNow - this.gestureStart.angle);
			const snapped = this.snapAngle(rawAngle);
			this.pose.cx = this.gestureStart.startPose.cx + (midNow.x - this.gestureStart.mid.x);
			this.pose.cy = this.gestureStart.startPose.cy + (midNow.y - this.gestureStart.mid.y);
			this.pose.angleDeg = snapped.angle;
			this.wheelRawAngleDeg = snapped.angle;
			this.updatePose(snapped.snapped);
		}
	}

	private blockNativeTouchZoom(el: HTMLElement): void {
		const stop = (e: Event) => {
			const target = e.target as HTMLElement | null;
			const isDial = Boolean(target?.closest?.(".excalidraw-apple-ruler-dial"));
			const touchEvent = e as TouchEvent;
			if (
				isDial &&
				(e.type === "touchstart" || e.type === "touchmove") &&
				(!touchEvent.touches || touchEvent.touches.length <= 1)
			) {
				e.stopPropagation();
				return;
			}
			e.preventDefault();
			e.stopPropagation();
		};
		el.addEventListener("touchstart", stop, { passive: false });
		el.addEventListener("touchmove", stop, { passive: false });
		el.addEventListener("gesturestart", stop, { passive: false });
		el.addEventListener("gesturechange", stop, { passive: false });
		el.addEventListener("gestureend", stop, { passive: false });
	}

	private clearPointer(pointerId: number): void {
		if (this.activeStroke && pointerId === this.activeStroke.pointerId) {
			this.activeStroke = null;
			this.previewLine.classList.add("is-hidden");
			this.lengthLabel.addClass("is-hidden");
		}
		if (this.activeTouches.has(pointerId)) {
			this.activeTouches.delete(pointerId);
			this.snapshotGesture();
		}
	}

	private bindEdgeEvents(zone: HTMLDivElement, edge: "top" | "bottom"): void {
		this.blockNativeTouchZoom(zone);

		zone.addEventListener("pointerdown", (e) => {
			if (this.canDrawWithPointer(e)) {
				this.startStroke(e, edge);
				return;
			}
			if (e.pointerType === "touch") {
				e.stopPropagation();
				e.preventDefault();
				this.closeAnglePopover();
				zone.setPointerCapture(e.pointerId);
				this.activeTouches.set(e.pointerId, this.clientToLocal(e.clientX, e.clientY));
				this.snapshotGesture();
			}
		});
		zone.addEventListener("pointermove", (e) => {
			if (this.activeStroke && e.pointerId === this.activeStroke.pointerId) {
				this.moveStroke(e);
			} else if (this.activeTouches.has(e.pointerId)) {
				this.handleTouchMove(e);
			}
		});
		zone.addEventListener("pointerup", (e) => {
			if (this.activeStroke && e.pointerId === this.activeStroke.pointerId) {
				void this.finishStroke(e);
			} else if (this.activeTouches.has(e.pointerId)) {
				this.activeTouches.delete(e.pointerId);
				this.snapshotGesture();
			}
		});
		zone.addEventListener("pointercancel", (e) => {
			this.clearPointer(e.pointerId);
		});
		zone.addEventListener("lostpointercapture", (e) => {
			this.clearPointer(e.pointerId);
		});
	}

	private bindBodyEvents(): void {
		this.blockNativeTouchZoom(this.bodyEl);

		this.bodyEl.addEventListener("pointerdown", (e) => {
			if (e.pointerType === "pen") {
				const hostPt = this.clientToLocal(e.clientX, e.clientY);
				const dx = hostPt.x - this.pose.cx;
				const dy = hostPt.y - this.pose.cy;
				const rad = -this.pose.angleDeg * DEG_TO_RAD;
				const perp = dx * Math.sin(rad) + dy * Math.cos(rad);
				const edge: "top" | "bottom" = perp <= 0 ? "top" : "bottom";
				if (Math.abs(perp) >= this.settings.rulerThickness / 2 - 18) {
					this.startStroke(e, edge);
					return;
				}
				e.stopPropagation();
				e.preventDefault();
				return;
			}

			e.stopPropagation();
			e.preventDefault();
			this.closeAnglePopover();
			this.bodyEl.setPointerCapture(e.pointerId);
			this.activeTouches.set(e.pointerId, this.clientToLocal(e.clientX, e.clientY));
			this.snapshotGesture();
		});

		this.bodyEl.addEventListener("pointermove", (e) => {
			if (this.activeStroke && e.pointerId === this.activeStroke.pointerId) {
				this.moveStroke(e);
				return;
			}
			if (this.activeTouches.has(e.pointerId)) {
				this.handleTouchMove(e);
			}
		});

		this.bodyEl.addEventListener("pointerup", (e) => {
			if (this.activeStroke && e.pointerId === this.activeStroke.pointerId) {
				void this.finishStroke(e);
				return;
			}
			if (this.activeTouches.has(e.pointerId)) {
				this.activeTouches.delete(e.pointerId);
				this.snapshotGesture();
			}
		});

		this.bodyEl.addEventListener("pointercancel", (e) => {
			this.clearPointer(e.pointerId);
		});

		this.bodyEl.addEventListener("lostpointercapture", (e) => {
			this.clearPointer(e.pointerId);
		});

		this.bodyEl.addEventListener(
			"wheel",
			(e) => {
				e.preventDefault();
				e.stopPropagation();
				const delta = e.deltaY > 0 ? 2 : -2;
				this.wheelRawAngleDeg += delta;
				const snapped = this.snapAngle(this.wheelRawAngleDeg);
				this.pose.angleDeg = snapped.angle;
				this.updatePose(snapped.snapped);
			},
			{ passive: false }
		);
	}
}

export default class ExcalidrawAppleRulerPlugin extends Plugin {
	settings: AppleRulerSettings = DEFAULT_SETTINGS;
	private activeRuler: RulerOverlayController | null = null;
	private toolbarObservers = new Map<HTMLElement, MutationObserver>();

	async onload(): Promise<void> {
		await this.loadSettings();

		this.addRibbonIcon("ruler", "Toggle Excalidraw ruler", () => {
			this.toggleRuler();
		});

		this.addCommand({
			id: "toggle-excalidraw-ruler",
			name: "Toggle floating ruler on active Excalidraw canvas",
			callback: () => this.toggleRuler(),
		});

		this.registerEvent(
			this.app.workspace.on("active-leaf-change", (leaf: WorkspaceLeaf | null) => {
				if (this.activeRuler && leaf?.view.getViewType() !== "excalidraw") {
					this.closeRuler();
				}
				this.syncExcalidrawToolbars();
			})
		);

		this.registerEvent(
			this.app.workspace.on("layout-change", () => {
				this.syncExcalidrawToolbars();
			})
		);

		this.app.workspace.onLayoutReady(() => {
			this.syncExcalidrawToolbars();
		});

		this.addSettingTab(new AppleRulerSettingTab(this.app, this));
	}

	onunload(): void {
		this.closeRuler();
		this.removeAllToolbarButtons();
	}

	async loadSettings(): Promise<void> {
		const loaded = (await this.loadData()) as Partial<AppleRulerSettings> & {
			unit?: string;
			angleMode?: string;
		} | null;
		const merged: AppleRulerSettings = { ...DEFAULT_SETTINGS, ...(loaded ?? {}) };

		// Migrate removed measurement units (cm / in) cleanly to Obsidian grid units
		if (merged.unit !== "unit" && merged.unit !== "px") {
			merged.unit = DEFAULT_SETTINGS.unit;
		}

		if (merged.angleMode !== "goniometric" && merged.angleMode !== "flat180") {
			merged.angleMode = DEFAULT_SETTINGS.angleMode;
		}

		// Migrate v1.x angleSnapIncrement === 0 ("Off") to angleSnapEnabled = false
		if (loaded && typeof loaded.angleSnapEnabled !== "boolean") {
			if (loaded.angleSnapIncrement === 0) {
				merged.angleSnapEnabled = false;
				merged.angleSnapIncrement = DEFAULT_SETTINGS.angleSnapIncrement;
			} else {
				merged.angleSnapEnabled = true;
			}
		}

		const validIncrement = sanitizeAngleSnapIncrement(Number(merged.angleSnapIncrement));
		merged.angleSnapIncrement = validIncrement ?? DEFAULT_SETTINGS.angleSnapIncrement;

		this.settings = merged;
	}

	async saveSettings(): Promise<void> {
		await this.saveData(this.settings);
		this.activeRuler?.refreshSettings();
		if (this.settings.showInExcalidrawToolbar) {
			this.syncExcalidrawToolbars();
		} else {
			this.removeAllToolbarButtons();
		}
	}

	private syncExcalidrawToolbars(): void {
		if (!this.settings.showInExcalidrawToolbar) return;

		const leaves = this.app.workspace.getLeavesOfType("excalidraw");
		for (const leaf of leaves) {
			const rootEl = leaf.view.containerEl;
			this.injectToolbarButton(rootEl, leaf);

			if (!this.toolbarObservers.has(rootEl)) {
				const observer = new MutationObserver(() => {
					this.injectToolbarButton(rootEl, leaf);
				});
				observer.observe(rootEl, { childList: true, subtree: true });
				this.toolbarObservers.set(rootEl, observer);
			}
		}
	}

	private injectToolbarButton(rootEl: HTMLElement, leaf: WorkspaceLeaf): void {
		if (!this.settings.showInExcalidrawToolbar) return;
		if (rootEl.querySelector(`.${TOOLBAR_BTN_CLASS}`)) {
			this.updateToolbarButtonStates();
			return;
		}

		// Locate Excalidraw's Freedraw (Pen) button in the floating tool strip
		const freedrawInput = rootEl.querySelector<HTMLElement>(
			'input[data-testid="toolbar-freedraw"], [data-testid="toolbar-freedraw"]'
		);
		const freedrawAnchor =
			freedrawInput?.closest<HTMLElement>("label.ToolIcon, button.ToolIcon") ??
			rootEl.querySelector<HTMLElement>(
				'label.ToolIcon[title*="Freedraw"], label.ToolIcon[title*="Draw"], label.ToolIcon[title*="Disegn"]'
			);

		if (!freedrawAnchor) return;

		const btn = createEl("button", {
			cls: ["ToolIcon", "ToolIcon_type_button", TOOLBAR_BTN_CLASS],
			attr: {
				type: "button",
				"aria-label": "Toggle floating ruler",
				title: "Toggle Apple Pencil ruler",
			},
		});

		const iconWrap = btn.createDiv({ cls: "ToolIcon__icon" });
		iconWrap.appendChild(createRulerSvgIcon());

		btn.addEventListener("pointerdown", (e) => e.stopPropagation());
		btn.addEventListener("click", (e) => {
			e.stopPropagation();
			e.preventDefault();
			btn.blur();
			this.app.workspace.setActiveLeaf(leaf, { focus: true });
			this.toggleRuler(leaf);
		});

		freedrawAnchor.insertAdjacentElement("afterend", btn);
		this.updateToolbarButtonStates();
	}

	private updateToolbarButtonStates(): void {
		const isOpen = this.activeRuler !== null;
		document.querySelectorAll<HTMLElement>(`.${TOOLBAR_BTN_CLASS}`).forEach((btn) => {
			btn.toggleClass("is-active", isOpen);
			btn.toggleClass("ToolIcon--checked", isOpen);
			btn.setAttribute("aria-pressed", String(isOpen));
		});
	}

	private removeAllToolbarButtons(): void {
		for (const observer of this.toolbarObservers.values()) {
			observer.disconnect();
		}
		this.toolbarObservers.clear();
		document.querySelectorAll(`.${TOOLBAR_BTN_CLASS}`).forEach((el) => el.remove());
	}

	private closeRuler(): void {
		if (this.activeRuler) {
			this.activeRuler.destroy();
			this.activeRuler = null;
			this.updateToolbarButtonStates();
		}
	}

	private toggleRuler(explicitLeaf?: WorkspaceLeaf): void {
		if (this.activeRuler) {
			this.closeRuler();
			new Notice("Ruler hidden");
			return;
		}

		const ea = (window as unknown as { ExcalidrawAutomate?: ExcalidrawAutomateAPI }).ExcalidrawAutomate;
		const targetLeaf = explicitLeaf ?? this.app.workspace.getMostRecentLeaf();
		const activeView = targetLeaf?.view;

		if (!ea || !activeView || activeView.getViewType() !== "excalidraw") {
			new Notice("Open an Excalidraw drawing first to use the ruler.");
			return;
		}

		const containerEl =
			activeView.containerEl.querySelector<HTMLElement>(".excalidraw") ?? activeView.containerEl;

		ea.setView(activeView);
		this.activeRuler = new RulerOverlayController(
			containerEl,
			activeView,
			ea,
			this.settings,
			() => this.closeRuler()
		);
		this.updateToolbarButtonStates();
		new Notice("Ruler active — drag with 1 finger, rotate with 2 fingers, tap angle to pick");
	}
}

class AppleRulerSettingTab extends PluginSettingTab {
	plugin: ExcalidrawAppleRulerPlugin;

	constructor(app: App, plugin: ExcalidrawAppleRulerPlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	getSettingDefinitions(): SettingDefinitionItem[] {
		return [
			{
				type: "group",
				heading: "Ruler appearance and snapping",
				items: [
					{
						name: "Show ruler button next to Pen in Excalidraw toolbar",
						desc: "Automatically dock a quick toggle button beside the Freedraw Pen tool.",
						control: {
							type: "toggle",
							key: "showInExcalidrawToolbar",
							defaultValue: DEFAULT_SETTINGS.showInExcalidrawToolbar,
						},
					},
					{
						name: "Measurement unit",
						desc: "Scale used for tick marks and live line length readouts. Unit equals one small Excalidraw grid square and scales with zoom.",
						control: {
							type: "dropdown",
							key: "unit",
							defaultValue: DEFAULT_SETTINGS.unit,
							options: {
								unit: "Obsidian grid (Unit)",
								px: "Screen pixels (px)",
							},
						},
					},
					{
						name: "Angle display mode",
						desc: "Goniometric starts at 0° when horizontal (counter-clockwise positive, clockwise negative). Flat 180° starts at 180° when horizontal (0°–360° counter-clockwise).",
						control: {
							type: "dropdown",
							key: "angleMode",
							defaultValue: DEFAULT_SETTINGS.angleMode,
							options: {
								goniometric: "Goniometric (0° flat, CCW +, CW −)",
								flat180: "Flat 180° (180° flat, 0°–360°)",
							},
						},
					},
					{
						name: "Magnetic angle snap",
						desc: "Enable or disable snapping to angle increments while rotating the ruler.",
						control: {
							type: "toggle",
							key: "angleSnapEnabled",
							defaultValue: DEFAULT_SETTINGS.angleSnapEnabled,
						},
					},
					{
						name: "Angle snap increment (degrees)",
						desc: "Custom snap interval in degrees (e.g. 5, 10, 15, 22.5, 45).",
						visible: () => this.plugin.settings.angleSnapEnabled,
						control: {
							type: "number",
							key: "angleSnapIncrement",
							defaultValue: DEFAULT_SETTINGS.angleSnapIncrement,
							placeholder: "15",
							min: 0.5,
							max: 180,
							step: "any",
							validate: (value) => {
								if (sanitizeAngleSnapIncrement(value) === null) {
									return "Enter a value greater than 0 and up to 180 degrees.";
								}
							},
						},
					},
					{
						name: "Apple Pencil edge snap distance",
						desc: "Distance in pixels from the ruler edge that magnetically catches strokes.",
						control: {
							type: "slider",
							key: "edgeSnapDistance",
							defaultValue: DEFAULT_SETTINGS.edgeSnapDistance,
							min: 12,
							max: 48,
							step: 2,
						},
					},
					{
						name: "Draw with Apple Pencil only",
						desc: "Ignore finger strokes near the ruler on iPad so multi-touch only moves and rotates.",
						control: {
							type: "toggle",
							key: "penOnlyDraw",
							defaultValue: DEFAULT_SETTINGS.penOnlyDraw,
						},
					},
					{
						name: "Show live length readout",
						desc: "Display segment length next to the pencil tip while drawing along the edge.",
						control: {
							type: "toggle",
							key: "showLiveLength",
							defaultValue: DEFAULT_SETTINGS.showLiveLength,
						},
					},
					{
						name: "Excalidraw line roughness",
						desc: "Choose whether ruler lines render cleanly or inherit Excalidraw roughness.",
						control: {
							type: "dropdown",
							key: "roughnessMode",
							defaultValue: DEFAULT_SETTINGS.roughnessMode,
							options: {
								architect: "Architect (0)",
								artist: "Artist (1)",
								cartoonist: "Cartoonist (2)",
								inherit: "Inherit active Excalidraw style",
							},
						},
					},
				],
			},
		];
	}

	getControlValue(key: string): unknown {
		switch (key) {
			case "showInExcalidrawToolbar":
				return this.plugin.settings.showInExcalidrawToolbar;
			case "unit":
				return this.plugin.settings.unit;
			case "angleMode":
				return this.plugin.settings.angleMode;
			case "angleSnapEnabled":
				return this.plugin.settings.angleSnapEnabled;
			case "angleSnapIncrement":
				return this.plugin.settings.angleSnapIncrement;
			case "edgeSnapDistance":
				return this.plugin.settings.edgeSnapDistance;
			case "penOnlyDraw":
				return this.plugin.settings.penOnlyDraw;
			case "showLiveLength":
				return this.plugin.settings.showLiveLength;
			case "roughnessMode":
				return this.plugin.settings.roughnessMode;
			default:
				return undefined;
		}
	}

	async setControlValue(key: string, value: unknown): Promise<void> {
		switch (key) {
			case "showInExcalidrawToolbar":
				this.plugin.settings.showInExcalidrawToolbar = Boolean(value);
				break;
			case "unit":
				if (value === "unit" || value === "px") {
					this.plugin.settings.unit = value;
				}
				break;
			case "angleMode":
				if (value === "goniometric" || value === "flat180") {
					this.plugin.settings.angleMode = value;
				}
				break;
			case "angleSnapEnabled":
				this.plugin.settings.angleSnapEnabled = Boolean(value);
				await this.plugin.saveSettings();
				if (typeof this.update === "function") {
					this.update();
				}
				return;
			case "angleSnapIncrement": {
				const parsed = sanitizeAngleSnapIncrement(Number(value));
				if (parsed !== null) {
					this.plugin.settings.angleSnapIncrement = parsed;
				}
				break;
			}
			case "edgeSnapDistance":
				this.plugin.settings.edgeSnapDistance = Number(value);
				break;
			case "penOnlyDraw":
				this.plugin.settings.penOnlyDraw = Boolean(value);
				break;
			case "showLiveLength":
				this.plugin.settings.showLiveLength = Boolean(value);
				break;
			case "roughnessMode":
				if (
					value === "architect" ||
					value === "artist" ||
					value === "cartoonist" ||
					value === "inherit"
				) {
					this.plugin.settings.roughnessMode = value;
				}
				break;
			default:
				return;
		}
		await this.plugin.saveSettings();
	}

	display(): void {
		const { containerEl } = this;
		containerEl.empty();

		new Setting(containerEl).setName("Ruler appearance and snapping").setHeading();

		new Setting(containerEl)
			.setName("Show ruler button next to Pen in Excalidraw toolbar")
			.setDesc("Automatically dock a quick toggle button beside the Freedraw Pen tool.")
			.addToggle((toggle) =>
				toggle
					.setValue(this.plugin.settings.showInExcalidrawToolbar)
					.onChange(async (value) => {
						this.plugin.settings.showInExcalidrawToolbar = value;
						await this.plugin.saveSettings();
					})
			);

		new Setting(containerEl)
			.setName("Measurement unit")
			.setDesc(
				"Scale used for tick marks and live line length readouts. Unit equals one small Excalidraw grid square and scales with zoom."
			)
			.addDropdown((dropdown) =>
				dropdown
					.addOption("unit", "Obsidian grid (Unit)")
					.addOption("px", "Screen pixels (px)")
					.setValue(this.plugin.settings.unit)
					.onChange(async (value) => {
						this.plugin.settings.unit = value as RulerUnit;
						await this.plugin.saveSettings();
					})
			);

		new Setting(containerEl)
			.setName("Angle display mode")
			.setDesc(
				"Goniometric starts at 0° when horizontal (counter-clockwise positive, clockwise negative). Flat 180° starts at 180° when horizontal (0°–360° counter-clockwise)."
			)
			.addDropdown((dropdown) =>
				dropdown
					.addOption("goniometric", "Goniometric (0° flat, CCW +, CW −)")
					.addOption("flat180", "Flat 180° (180° flat, 0°–360°)")
					.setValue(this.plugin.settings.angleMode)
					.onChange(async (value) => {
						this.plugin.settings.angleMode = value as AngleDisplayMode;
						await this.plugin.saveSettings();
					})
			);

		new Setting(containerEl)
			.setName("Magnetic angle snap")
			.setDesc("Enable or disable snapping to angle increments while rotating the ruler.")
			.addToggle((toggle) =>
				toggle
					.setValue(this.plugin.settings.angleSnapEnabled)
					.onChange(async (value) => {
						this.plugin.settings.angleSnapEnabled = value;
						await this.plugin.saveSettings();
						this.display();
					})
			);

		if (this.plugin.settings.angleSnapEnabled) {
			new Setting(containerEl)
				.setName("Angle snap increment (degrees)")
				.setDesc("Custom snap interval in degrees (e.g. 5, 10, 15, 22.5, 45).")
				.addText((text) => {
					text.inputEl.type = "number";
					text.inputEl.min = "0.5";
					text.inputEl.max = "180";
					text.inputEl.step = "any";
					text
						.setPlaceholder("15")
						.setValue(String(this.plugin.settings.angleSnapIncrement))
						.onChange(async (raw) => {
							const normalized = raw.trim().replace(",", ".");
							if (!normalized) return;
							const parsed = sanitizeAngleSnapIncrement(Number(normalized));
							if (parsed !== null) {
								this.plugin.settings.angleSnapIncrement = parsed;
								await this.plugin.saveSettings();
							}
						});
				});
		}

		new Setting(containerEl)
			.setName("Apple Pencil edge snap distance")
			.setDesc("Distance in pixels from the ruler edge that magnetically catches strokes.")
			.addSlider((slider) =>
				slider
					.setLimits(12, 48, 2)
					.setValue(this.plugin.settings.edgeSnapDistance)
					.onChange(async (value) => {
						this.plugin.settings.edgeSnapDistance = value;
						await this.plugin.saveSettings();
					})
			);

		new Setting(containerEl)
			.setName("Draw with Apple Pencil only")
			.setDesc("Ignore finger strokes near the ruler on iPad so multi-touch only moves and rotates.")
			.addToggle((toggle) =>
				toggle.setValue(this.plugin.settings.penOnlyDraw).onChange(async (value) => {
					this.plugin.settings.penOnlyDraw = value;
					await this.plugin.saveSettings();
				})
			);

		new Setting(containerEl)
			.setName("Show live length readout")
			.setDesc("Display segment length next to the pencil tip while drawing along the edge.")
			.addToggle((toggle) =>
				toggle.setValue(this.plugin.settings.showLiveLength).onChange(async (value) => {
					this.plugin.settings.showLiveLength = value;
					await this.plugin.saveSettings();
				})
			);

		new Setting(containerEl)
			.setName("Excalidraw line roughness")
			.setDesc("Choose whether ruler lines render cleanly or inherit Excalidraw roughness.")
			.addDropdown((dropdown) =>
				dropdown
					.addOption("architect", "Architect (0)")
					.addOption("artist", "Artist (1)")
					.addOption("cartoonist", "Cartoonist (2)")
					.addOption("inherit", "Inherit active Excalidraw style")
					.setValue(this.plugin.settings.roughnessMode)
					.onChange(async (value) => {
						this.plugin.settings.roughnessMode = value as RoughnessMode;
						await this.plugin.saveSettings();
					})
			);
	}
}
