import { createCustomElement, actionTypes } from "@servicenow/ui-core";
import snabbdom from "@servicenow/ui-renderer-snabbdom";
import styles from "./styles.scss";
import { drawChart } from "./chart";
import { SAMPLE_SERIES } from "./sampleData";

const {
	COMPONENT_RENDERED,
	COMPONENT_DOM_READY,
	COMPONENT_PROPERTY_CHANGED,
	COMPONENT_DISCONNECTED,
} = actionTypes;

const view = () => <div className="rc-root" />;

const getContainer = (host) =>
	host && host.shadowRoot
		? host.shadowRoot.querySelector(".rc-root") ||
			host.shadowRoot.querySelector("div")
		: null;

const cssLen = (v, fallback) => {
	if (v === undefined || v === null || v === "") return fallback;
	return /^\d+(\.\d+)?$/.test(String(v)) ? `${v}px` : String(v);
};

const render = ({ host, properties, dispatch }) => {
	const container = getContainer(host);
	if (!container) return;
	host.style.display = "block";
	host.style.boxSizing = "border-box";
	host.style.width = cssLen(properties.componentWidth, "100%");
	host.style.maxWidth = "100%";
	host.style.padding = cssLen(properties.componentPadding, "0");
	// optional widget border (Header & border section)
	const borderW = parseFloat(properties.borderWidth) || 0;
	host.style.border =
		properties.borderColor && borderW > 0
			? `${borderW}px solid ${properties.borderColor}`
			: "none";
	host.style.borderRadius = cssLen(properties.borderRadius, "0");
	const series =
		Array.isArray(properties.series) && properties.series.length
			? properties.series
			: SAMPLE_SERIES;
	const effectiveProps = { ...properties, series };
	host._last = { container, props: effectiveProps, dispatch };
	try {
		drawChart(container, effectiveProps, dispatch);
		host._w =
			container.getBoundingClientRect().width || container.clientWidth || 0;
	} catch (e) {
		container.textContent = `Chart error: ${e && e.message ? e.message : String(e)}`;
		if (typeof console !== "undefined") console.error("[rc] render failed", e);
	}
};

createCustomElement("x-2114311-radar-chart-uic", {
	renderer: { type: snabbdom },
	view,
	styles,
	properties: {
		// Keep in sync with now-ui.json. JSON-typed defaults (series, palettes) live HERE.
		series: { default: SAMPLE_SERIES },
		// Header & border
		chartTitle: { default: "Service Health Scorecard" },
		titleFontSize: { default: 18 },
		titleColor: { default: "#374151" },
		componentWidth: { default: "50%" },
		componentPadding: { default: "12px" },
		backgroundColor: { default: "transparent" },
		borderColor: { default: "" },
		borderWidth: { default: 0 },
		borderRadius: { default: 0 },
		// Display
		chartHeight: { default: 400 },
		fontFamily: { default: "" },
		animate: { default: true },
		animationDuration: { default: 800 },
		animationEasing: { default: "cubicOut" },
		animationStagger: { default: 0 },
		hoverHighlight: { default: true },
		hoverDimOthers: { default: false },
		hoverColor: { default: "" },
		// Drop shadow
		dropShadow: { default: true },
		shadowColor: { default: "rgba(0,0,0,0.25)" },
		shadowBlur: { default: 4 },
		// Arc & angles
		startAngle: { default: 0 },
		// Radar grid / shape
		maxValue: { default: null },
		levels: { default: 5 },
		gridShape: { default: "polygon" },
		gridColor: { default: "#e5e7eb" },
		curveType: { default: "linear" },
		strokeWidth: { default: 2 },
		fillOpacity: { default: 0.25 },
		showDots: { default: true },
		dotRadius: { default: 3 },
		showAxisLabels: { default: true },
		axisFontSize: { default: 12 },
		axisTextColor: { default: "#374151" },
		axisColor: { default: "#6b7280" },
		axisFontFamily: { default: "" },
		showLevelLabels: { default: true },
		levelLabelFormat: { default: "" },
		valueFormat: { default: "" },
		// Data label
		showValueLabels: { default: true },
		valueLabelPosition: { default: "inside" },
		valueLabelFormat: { default: "" },
		// Colors
		useSeriesColors: { default: true },
		colorScheme: { default: "category10" },
		colorPalette: {
			default: [
				"#2E93fA",
				"#66DA26",
				"#546E7A",
				"#E91E63",
				"#FF9800",
				"#9C27B0",
			],
		},
		// Legend
		showLegend: { default: true },
		legendPosition: { default: "bottom" },
		legendFontSize: { default: 12 },
		legendInteractive: { default: false },
		// Tooltip
		showTooltip: { default: true },
		tooltipTemplate: {
			default:
				"{swatch}<strong>{seriesName}</strong><br/>{axis}: {formattedValue}",
		},
		tooltipFollowCursor: { default: true },
		tooltipBackground: { default: "rgba(17,24,39,0.92)" },
		tooltipTextColor: { default: "#ffffff" },
		tooltipFontSize: { default: 12 },
	},
	actionHandlers: {
		[COMPONENT_RENDERED]: render,
		[COMPONENT_PROPERTY_CHANGED]: render,
		[COMPONENT_DOM_READY]: (coeffects) => {
			const { host } = coeffects;
			render(coeffects);
			if (typeof ResizeObserver !== "undefined" && !host._ro) {
				const ro = new ResizeObserver(() => {
					const last = host._last;
					if (!last || !last.container) return;
					const wNow =
						last.container.getBoundingClientRect().width ||
						last.container.clientWidth ||
						0;
					const prev = host._w || 0;
					if (Math.abs(wNow - prev) < 1) return;
					const wasUnsized = prev < 1;
					host._w = wNow;
					drawChart(
						last.container,
						{ ...last.props, animate: wasUnsized ? last.props.animate : false },
						last.dispatch,
					);
				});
				const target = getContainer(host);
				if (target) {
					ro.observe(target);
					host._ro = ro;
				}
			}
		},
		[COMPONENT_DISCONNECTED]: ({ host }) => {
			if (host._ro) {
				host._ro.disconnect();
				host._ro = null;
			}
		},
	},
});
