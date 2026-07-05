/**
 * D3 radar / spider chart renderer.
 *
 * `drawChart` fully (re)renders the chart into `container` on every call. It owns
 * the SVG subtree imperatively while the Seismic/snabbdom view only provides the
 * stable host container. Re-rendering on each property change keeps the
 * look-and-feel fully driven by the UI Builder property panel.
 *
 * We import the specific d3 functions we use as NAMED imports (rather than
 * `import * as d3`): the ServiceNow production build tree-shakes a namespace
 * object that's passed around, which would strip methods like `select`.
 *
 * No `d3-transition` -- it gets tree-shaken out of the prod bundle. The grow-in
 * animation runs on `requestAnimationFrame`.
 *
 * dispatch(actionName, payload) emits the custom actions declared in now-ui.json
 * (CHART_CLICKED / SERIES_CLICKED / POINT_HOVERED) so page authors can hook them
 * as event handlers in UI Builder.
 *
 * DATA SHAPE: an array of series, each giving a value per named axis:
 *   [ { name, color?, data: [ { axis, value } ] } ]
 * The set of axes is the union of axis names across series (first-seen order; a
 * series missing an axis is treated as 0). An explicit-axes object form is also
 * accepted and normalized into the same internal model:
 *   { axes: [...], series: [ { name, color, values: [...] } ] }
 */
import { select } from 'd3-selection';
import { scaleLinear } from 'd3-scale';
import { lineRadial, curveLinearClosed, curveCardinalClosed } from 'd3-shape';
import {
	schemeCategory10, schemeTableau10, schemeSet2, schemeSet3,
	schemePaired, schemeDark2, schemePastel1, schemeAccent
} from 'd3-scale-chromatic';
import { format } from 'd3-format';
import { color as d3color } from 'd3-color';
import {
	easeLinear, easeCubicOut, easeCubicInOut, easeQuadOut,
	easeExpOut, easeBackOut, easeBounceOut, easeElasticOut
} from 'd3-ease';

// Named categorical schemes selectable via the `colorScheme` property.
const COLOR_SCHEMES = {
	category10: schemeCategory10,
	tableau10: schemeTableau10,
	set2: schemeSet2,
	set3: schemeSet3,
	paired: schemePaired,
	dark2: schemeDark2,
	pastel1: schemePastel1,
	accent: schemeAccent
};

// Easing curves selectable via the `animationEasing` property.
const EASINGS = {
	linear: easeLinear,
	cubicOut: easeCubicOut,
	cubicInOut: easeCubicInOut,
	quadOut: easeQuadOut,
	expOut: easeExpOut,
	backOut: easeBackOut,
	bounceOut: easeBounceOut,
	elasticOut: easeElasticOut
};

const num = (v, fallback) => {
	const n = typeof v === 'string' ? parseFloat(v) : v;
	return Number.isFinite(n) ? n : fallback;
};

const isBlank = (v) => v === undefined || v === null || v === '';

const escapeHtml = (s) => String(s)
	.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
	.replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const swatchHtml = (cssColor) => {
	const safe = String(cssColor).replace(/[^a-zA-Z0-9#(),.%\s-]/g, '');
	return `<span class="rc-tt-swatch" style="background:${safe}"></span>`;
};

/** "Nice" round up of a max value (e.g. 73 -> 80, 0.42 -> 0.5). */
const niceMax = (v) => {
	if (!Number.isFinite(v) || v <= 0) return 1;
	const exp = Math.floor(Math.log10(v));
	const mag = Math.pow(10, exp);
	const f = v / mag;
	let nice;
	if (f <= 1) nice = 1;
	else if (f <= 2) nice = 2;
	else if (f <= 2.5) nice = 2.5;
	else if (f <= 5) nice = 5;
	else nice = 10;
	return nice * mag;
};

/**
 * Normalize the `series` property into { axes: [name], series: [{ name, color,
 * values: [num] }] } where values are aligned to the axes order.
 * Accepts the series-of-points form AND the explicit { axes, series:[{values}] }
 * object form.
 */
const normalizeData = (raw) => {
	// explicit-axes object form
	if (raw && !Array.isArray(raw) && typeof raw === 'object' && Array.isArray(raw.series)) {
		const axes = (Array.isArray(raw.axes) ? raw.axes : []).map((a) => String(a));
		const series = raw.series.filter((s) => s && typeof s === 'object').map((s) => {
			const vals = Array.isArray(s.values) ? s.values : (Array.isArray(s.data) ? s.data : []);
			const values = axes.map((ax, i) => {
				if (Array.isArray(s.values)) return num(vals[i], 0);
				// data:[{axis,value}] inside the object form
				const found = vals.find((d) => d && String(d.axis) === ax);
				return found ? num(found.value, 0) : 0;
			});
			return { name: s.name === undefined ? '' : String(s.name), color: s.color || null, values, raw: s };
		});
		return { axes, series };
	}

	// series-of-points form: [ { name, color, data: [ { axis, value } ] } ]
	const list = Array.isArray(raw) ? raw.filter((s) => s && Array.isArray(s.data)) : [];
	const axisSeen = {};
	const axes = [];
	list.forEach((s) => {
		s.data.forEach((d) => {
			if (!d || d.axis === undefined || d.axis === null) return;
			const a = String(d.axis);
			if (!axisSeen[a]) { axisSeen[a] = true; axes.push(a); }
		});
	});
	const series = list.map((s) => {
		const map = {};
		s.data.forEach((d) => {
			if (!d || d.axis === undefined || d.axis === null) return;
			map[String(d.axis)] = num(d.value, 0);
		});
		const values = axes.map((a) => (map[a] === undefined ? 0 : map[a]));
		return { name: s.name === undefined ? '' : String(s.name), color: s.color || null, values, raw: s };
	});
	return { axes, series };
};

/** Brighten a color for hover emphasis. */
const brighten = (cssColor) => {
	const c = d3color(cssColor);
	return c ? c.brighter(0.5).formatHex() : cssColor;
};

export function drawChart(container, props, dispatch) {
	// ----- normalize data -----
	const { axes, series } = normalizeData(props.series);

	// ----- normalize look-and-feel props -----
	const backgroundColor = props.backgroundColor || 'transparent';
	const fontFamily = props.fontFamily || 'inherit';
	const chartTitle = props.chartTitle || '';
	const titleColor = props.titleColor || '#374151';
	const titleFontSize = num(props.titleFontSize, 18);

	const levels = Math.max(1, Math.round(num(props.levels, 5)));
	const gridShape = props.gridShape === 'circle' ? 'circle' : 'polygon';
	const gridColor = props.gridColor || '#e5e7eb';
	const curveType = props.curveType === 'smooth' ? 'smooth' : 'linear';
	const strokeWidth = Math.max(0, num(props.strokeWidth, 2));
	const fillOpacity = Math.max(0, Math.min(1, num(props.fillOpacity, 0.25)));
	const showDots = props.showDots !== false;
	const dotRadius = Math.max(0, num(props.dotRadius, 3));

	const showAxisLabels = props.showAxisLabels !== false;
	const axisFontSize = num(props.axisFontSize, 12);
	const axisTextColor = props.axisTextColor || '#374151';
	const axisColor = props.axisColor || '#6b7280';
	const axisFontFamily = props.axisFontFamily || fontFamily;
	const showLevelLabels = props.showLevelLabels !== false;

	const startAngleDeg = num(props.startAngle, 0); // 0 = first axis at 12 o'clock, +cw
	const startAngleRad = startAngleDeg * (Math.PI / 180);

	const dropShadow = props.dropShadow !== false;
	const shadowBlur = Math.max(0, num(props.shadowBlur, 4));

	const showValueLabels = props.showValueLabels !== false;
	const valueLabelPosition = ['inside', 'above', 'none'].indexOf(props.valueLabelPosition) > -1 ? props.valueLabelPosition : 'inside';

	const useSeriesColors = props.useSeriesColors !== false;
	const palette = Array.isArray(props.colorPalette) && props.colorPalette.length
		? props.colorPalette
		: ['#2E93fA', '#66DA26', '#546E7A', '#E91E63', '#FF9800', '#9C27B0'];
	const effectivePalette = (props.colorScheme && props.colorScheme !== 'custom' && COLOR_SCHEMES[props.colorScheme])
		? COLOR_SCHEMES[props.colorScheme]
		: palette;
	const colorFor = (i) => effectivePalette[i % effectivePalette.length];

	const animationDuration = Math.max(0, num(props.animationDuration, 800));
	const animate = props.animate !== false && animationDuration > 0;
	const animationStagger = Math.max(0, num(props.animationStagger, 0)); // ms delay per series
	const easeFn = EASINGS[props.animationEasing] || easeCubicOut;
	const hoverHighlight = props.hoverHighlight !== false;
	const hoverDimOthers = props.hoverDimOthers === true;
	const hoverColor = props.hoverColor || '';

	const showLegend = props.showLegend !== false;
	const legendPosition = ['top', 'right', 'bottom'].indexOf(props.legendPosition) > -1 ? props.legendPosition : 'bottom';
	const legendFontSize = num(props.legendFontSize, 12);
	const legendInteractive = props.legendInteractive === true;

	const showTooltip = props.showTooltip !== false;
	const tooltipTemplate = isBlank(props.tooltipTemplate)
		? '{swatch}<strong>{seriesName}</strong><br/>{axis}: {formattedValue}'
		: props.tooltipTemplate;
	const tooltipFollowCursor = props.tooltipFollowCursor !== false;
	const tooltipBackground = props.tooltipBackground || 'rgba(17,24,39,0.92)';
	const tooltipTextColor = props.tooltipTextColor || '#ffffff';
	const tooltipFontSize = num(props.tooltipFontSize, 12);

	const makeFmt = (spec) => {
		if (isBlank(spec)) return (n) => `${n}`;
		try { return format(spec); } catch (e) { return (n) => `${n}`; }
	};
	const valueFmt = makeFmt(props.valueFormat);
	const levelFmt = makeFmt(props.levelLabelFormat);
	const valueLabelFmt = makeFmt(props.valueLabelFormat);

	// ----- clear previous render -----
	const root = select(container);
	root.selectAll('*').remove();

	// ----- dimensions -----
	const rect = container.getBoundingClientRect();
	const measuredW = Math.floor(rect.width) || container.clientWidth || 0;
	const width = Math.max(220, measuredW || 600);
	const height = Math.max(160, num(props.chartHeight, 360));

	// ----- root svg + chart-level click target -----
	const svg = root
		.append('svg')
		.attr('class', 'rc-svg')
		.attr('width', width).attr('height', height)
		.attr('viewBox', `0 0 ${width} ${height}`)
		.style('font-family', fontFamily)
		.style('display', 'block')
		.on('click', () => {
			dispatch('CHART_CLICKED', { seriesCount: series.length, axisCount: axes.length });
		});

	// background rect so `backgroundColor` works
	svg.append('rect').attr('class', 'rc-bg').attr('width', width).attr('height', height).attr('fill', backgroundColor);

	// drop-shadow filter
	if (dropShadow) {
		const defs = svg.append('defs');
		const filter = defs.append('filter')
			.attr('id', 'rc-shadow')
			.attr('x', '-30%').attr('y', '-30%')
			.attr('width', '160%').attr('height', '160%');
		filter.append('feDropShadow')
			.attr('dx', 0)
			.attr('dy', 1)
			.attr('stdDeviation', shadowBlur)
			.attr('flood-color', props.shadowColor || 'rgba(0,0,0,0.25)');
	}

	// ----- title -----
	const drawTitle = () => {
		svg.append('text').attr('class', 'rc-title')
			.attr('x', width / 2).attr('y', titleFontSize + 2)
			.attr('text-anchor', 'middle').attr('fill', titleColor)
			.style('font-size', `${titleFontSize}px`).style('font-weight', '600').text(chartTitle);
	};

	// ----- empty state (no throw) -----
	if (!axes.length || !series.length) {
		if (chartTitle) drawTitle();
		svg.append('text')
			.attr('x', width / 2).attr('y', height / 2)
			.attr('text-anchor', 'middle').attr('fill', '#6b7280')
			.style('font-size', `${axisFontSize}px`).text('No data to display');
		return;
	}

	if (chartTitle) drawTitle();

	// hidden set survives redraws (legend toggle); stored on the container node
	const hidden = legendInteractive
		? (container.__rcHidden instanceof Set ? container.__rcHidden : (container.__rcHidden = new Set()))
		: new Set();

	// ----- layout margins (title + legend reserve) -----
	const margin = { top: 8, right: 8, bottom: 8, left: 8 };
	if (chartTitle) margin.top += titleFontSize + 14;

	const legendRowH = legendFontSize + 10;
	const legendItemW = (name) => 16 + String(name).length * (legendFontSize * 0.62) + 18;
	const showThisLegend = showLegend && series.length > 0;
	let legendW = 0;
	if (showThisLegend) {
		if (legendPosition === 'right') {
			legendW = Math.min(220, Math.max.apply(null, series.map((s, i) => legendItemW(s.name || `Series ${i + 1}`))) + 8);
			margin.right += legendW;
		} else if (legendPosition === 'top') {
			margin.top += legendRowH;
		} else {
			margin.bottom += legendRowH;
		}
	}

	// room for axis labels around the polygon — directional: side labels need
	// horizontal room sized to the longest label, top/bottom labels are single
	// line and need only ~one line of vertical room. Using one value for both
	// over-reserves vertically and leaves large title/legend gaps.
	const longestLabelLen = axes.reduce((m, a) => Math.max(m, String(a).length), 0);
	const labelRoomX = showAxisLabels
		? Math.min(120, Math.max(40, longestLabelLen * axisFontSize * 0.55))
		: 14;
	const labelRoomY = showAxisLabels ? (axisFontSize + 16) : 14;

	const innerW = Math.max(20, width - margin.left - margin.right);
	const innerH = Math.max(20, height - margin.top - margin.bottom);
	const cx = margin.left + innerW / 2;
	const cy = margin.top + innerH / 2;
	const radius = Math.max(10, Math.min(innerW / 2 - labelRoomX, innerH / 2 - labelRoomY));

	const numAxes = axes.length;
	const angleSlice = (2 * Math.PI) / numAxes;
	const angleAt = (i) => i * angleSlice - Math.PI / 2 + startAngleRad; // first axis at top + startAngle offset

	// ----- value domain / radial scale -----
	const allValues = [];
	series.forEach((s) => s.values.forEach((v) => { if (Number.isFinite(v)) allValues.push(v); }));
	const dataMax = allValues.length ? Math.max.apply(null, allValues) : 1;
	const explicitMax = isBlank(props.maxValue) ? null : num(props.maxValue, null);
	const maxValue = (explicitMax !== null && explicitMax > 0) ? explicitMax : niceMax(dataMax);
	const rScale = scaleLinear().domain([0, maxValue]).range([0, radius]);

	// point at axis i for a given radius value
	const pointAt = (i, value) => {
		const r = rScale(Math.max(0, value));
		const a = angleAt(i);
		return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
	};

	// ----- grid (rings + spokes) -----
	const gridG = svg.append('g').attr('class', 'rc-grid');

	// concentric rings
	for (let lvl = 1; lvl <= levels; lvl += 1) {
		const r = (radius * lvl) / levels;
		if (gridShape === 'circle') {
			gridG.append('circle')
				.attr('cx', cx).attr('cy', cy).attr('r', r)
				.attr('fill', 'none').attr('stroke', gridColor).attr('stroke-width', 1);
		} else {
			const pts = [];
			for (let i = 0; i < numAxes; i += 1) {
				const a = angleAt(i);
				pts.push(`${cx + r * Math.cos(a)},${cy + r * Math.sin(a)}`);
			}
			gridG.append('polygon')
				.attr('points', pts.join(' '))
				.attr('fill', 'none').attr('stroke', gridColor).attr('stroke-width', 1);
		}
	}

	// spokes
	for (let i = 0; i < numAxes; i += 1) {
		const a = angleAt(i);
		gridG.append('line')
			.attr('x1', cx).attr('y1', cy)
			.attr('x2', cx + radius * Math.cos(a)).attr('y2', cy + radius * Math.sin(a))
			.attr('stroke', axisColor).attr('stroke-width', 1);
	}

	// ----- ring (level) value labels along the top spoke -----
	if (showLevelLabels) {
		const lblG = svg.append('g').attr('class', 'rc-level-labels').style('pointer-events', 'none');
		for (let lvl = 1; lvl <= levels; lvl += 1) {
			const r = (radius * lvl) / levels;
			const val = (maxValue * lvl) / levels;
			lblG.append('text')
				.attr('x', cx + 4).attr('y', cy - r)
				.attr('dy', '0.32em')
				.attr('text-anchor', 'start')
				.attr('fill', '#9ca3af')
				.style('font-size', `${Math.max(9, axisFontSize - 2)}px`)
				.style('font-family', fontFamily)
				.text(levelFmt(val));
		}
	}

	// ----- axis labels at the outer end -----
	if (showAxisLabels) {
		const axG = svg.append('g').attr('class', 'rc-axis-labels').style('pointer-events', 'none');
		for (let i = 0; i < numAxes; i += 1) {
			const a = angleAt(i);
			const lx = cx + (radius + 12) * Math.cos(a);
			const ly = cy + (radius + 12) * Math.sin(a);
			const cosv = Math.cos(a);
			let anchor = 'middle';
			if (cosv > 0.2) anchor = 'start';
			else if (cosv < -0.2) anchor = 'end';
			axG.append('text')
				.attr('x', lx).attr('y', ly)
				.attr('dy', '0.32em')
				.attr('text-anchor', anchor)
				.attr('fill', axisTextColor)
				.style('font-size', `${axisFontSize}px`)
				.style('font-family', axisFontFamily)
				.text(axes[i]);
		}
	}

	// ----- radial line generator -----
	const radialLine = lineRadial()
		.radius((d) => d.r)
		.angle((d, i) => i * angleSlice + startAngleRad)
		.curve(curveType === 'smooth' ? curveCardinalClosed : curveLinearClosed);

	// ----- tooltip -----
	const tooltipEl = showTooltip
		? root.append('div').attr('class', 'rc-tooltip')
			.style('background', tooltipBackground).style('color', tooltipTextColor)
			.style('font-size', `${tooltipFontSize}px`).style('font-family', fontFamily)
			.style('opacity', 0).style('display', 'none')
		: null;

	const placeTooltip = (clientX, clientY, anchorX, anchorY) => {
		if (!tooltipEl) return;
		const cr = container.getBoundingClientRect();
		const node = tooltipEl.node();
		const tw = node.offsetWidth;
		const th = node.offsetHeight;
		let xPos;
		let yPos;
		if (tooltipFollowCursor) {
			xPos = clientX - cr.left + 14;
			yPos = clientY - cr.top + 14;
			if (yPos + th > cr.height) yPos = clientY - cr.top - th - 14;
		} else {
			xPos = anchorX - tw / 2;
			yPos = anchorY - th - 10;
			if (yPos < 0) yPos = anchorY + 10;
		}
		if (xPos + tw > cr.width) xPos = cr.width - tw - 4;
		if (xPos < 0) xPos = 4;
		if (yPos < 0) yPos = 4;
		tooltipEl.style('left', `${xPos}px`).style('top', `${yPos}px`);
	};

	const renderTemplate = (seriesName, axis, value, fill) => {
		const ctx = {
			seriesName,
			axis,
			value,
			formattedValue: valueFmt(value),
			color: fill
		};
		return tooltipTemplate.replace(/\{(\w+)\}/g, (m, key) => {
			if (key === 'swatch') return swatchHtml(fill);
			const v = ctx[key];
			return (v === undefined || v === null) ? '' : escapeHtml(v);
		});
	};

	// ----- visible series (legend-hidden filtered out) -----
	const seriesView = series.map((s, i) => ({
		name: s.name || `Series ${i + 1}`,
		color: (useSeriesColors && s.color) ? s.color : colorFor(i),
		values: s.values,
		index: i
	}));
	const visibleSeries = seriesView.filter((s) => !hidden.has(s.name));

	// ----- draw the series areas -----
	const seriesLayer = svg.append('g').attr('class', 'rc-series');

	const seriesNodes = visibleSeries.map((s) => {
		const data = s.values.map((v) => ({ r: rScale(Math.max(0, v)) }));
		const g = seriesLayer.append('g').attr('class', 'rc-series-item')
			.attr('data-series', s.name)
			.style('cursor', 'pointer');

		const path = g.append('path')
			.attr('class', 'rc-area')
			.attr('d', radialLine(data))
			.attr('transform', `translate(${cx},${cy})`)
			.attr('fill', s.color)
			.attr('fill-opacity', fillOpacity)
			.attr('stroke', s.color)
			.attr('stroke-width', strokeWidth)
			.attr('stroke-linejoin', 'round')
			.attr('filter', dropShadow ? 'url(#rc-shadow)' : null);

		// vertex dots
		let dots = null;
		if (showDots && dotRadius > 0) {
			dots = g.selectAll('circle').data(s.values.map((v, i) => ({ i, v }))).join('circle')
				.attr('class', 'rc-dot')
				.attr('cx', (d) => pointAt(d.i, d.v)[0])
				.attr('cy', (d) => pointAt(d.i, d.v)[1])
				.attr('r', dotRadius)
				.attr('fill', s.color)
				.attr('stroke', '#ffffff')
				.attr('stroke-width', 1);
		}

		return { s, g, path, dots, data };
	});

	// ----- hover interaction on series (highlight/dim + raise) -----
	const applyHover = (activeName) => {
		seriesNodes.forEach((n) => {
			const isActive = activeName === null || n.s.name === activeName;
			if (activeName !== null && n.s.name === activeName) n.g.raise();
			const baseFill = (useSeriesColors && series[n.s.index] && series[n.s.index].color) ? series[n.s.index].color : colorFor(n.s.index);
			const strokeCol = (hoverHighlight && activeName === n.s.name) ? (hoverColor || brighten(baseFill)) : baseFill;
			const fillCol = (hoverHighlight && activeName === n.s.name && hoverColor) ? hoverColor : baseFill;
			n.path
				.attr('stroke', strokeCol)
				.attr('fill', fillCol)
				.attr('fill-opacity', (activeName !== null && n.s.name === activeName) ? Math.min(1, fillOpacity + 0.2) : fillOpacity)
				.style('opacity', (hoverDimOthers && activeName !== null && !isActive) ? 0.25 : 1);
			if (n.dots) n.dots.style('opacity', (hoverDimOthers && activeName !== null && !isActive) ? 0.25 : 1);
		});
	};

	seriesNodes.forEach((n) => {
		n.g
			.on('mouseenter', () => { if (hoverHighlight || hoverDimOthers) applyHover(n.s.name); })
			.on('mouseleave', () => {
				if (hoverHighlight || hoverDimOthers) applyHover(null);
				if (tooltipEl) tooltipEl.style('opacity', 0).style('display', 'none');
			})
			.on('click', (event) => {
				event.stopPropagation();
				dispatch('SERIES_CLICKED', { seriesName: n.s.name, seriesIndex: n.s.index });
			});

		// vertex hover -> tooltip + POINT_HOVERED
		if (n.dots) {
			n.dots
				.on('mouseenter', (event, d) => {
					const value = d.v;
					if (tooltipEl) {
						tooltipEl.html(renderTemplate(n.s.name, axes[d.i], value, n.s.color))
							.style('display', 'block').style('opacity', 1);
						const p = pointAt(d.i, value);
						placeTooltip(event.clientX, event.clientY, p[0], p[1]);
					}
					if (hoverHighlight || hoverDimOthers) applyHover(n.s.name);
					dispatch('POINT_HOVERED', { seriesName: n.s.name, axis: axes[d.i], value });
				})
				.on('mousemove', (event, d) => {
					if (tooltipEl) {
						const p = pointAt(d.i, d.v);
						placeTooltip(event.clientX, event.clientY, p[0], p[1]);
					}
				})
				.on('mouseleave', () => {
					if (tooltipEl) tooltipEl.style('opacity', 0).style('display', 'none');
				});
		}
	});

	const maxDelay = animationStagger * Math.max(0, seriesNodes.length - 1);

	// ----- value labels at the vertices -----
	if (showValueLabels && valueLabelPosition !== 'none') {
		const above = valueLabelPosition === 'above';
		const fontPx = Math.max(9, axisFontSize - 1);
		const gap = dotRadius + 6;
		const labelData = [];
		visibleSeries.forEach((s) => {
			s.values.forEach((v, i) => {
				if (v === 0) return;
				labelData.push({ i, v, color: s.color });
			});
		});
		// 'above' sits just outward of the vertex along its spoke; 'inside' pulls
		// the label toward the center instead.
		const labelR = (d) => {
			const r = rScale(Math.max(0, d.v));
			return above ? r + gap : Math.max(0, r - gap);
		};
		const labels = svg.append('g').attr('class', 'rc-value-labels')
			.style('pointer-events', 'none')
			.selectAll('text')
			.data(labelData)
			.join('text')
			.attr('x', (d) => cx + labelR(d) * Math.cos(angleAt(d.i)))
			.attr('y', (d) => cy + labelR(d) * Math.sin(angleAt(d.i)))
			.attr('text-anchor', 'middle')
			.attr('dy', '0.32em')
			.attr('fill', (d) => (above ? axisTextColor : d.color))
			.style('font-size', `${fontPx}px`)
			.style('font-weight', '600')
			.style('font-family', fontFamily)
			.style('opacity', animate ? 0 : 1)
			.text((d) => valueLabelFmt(d.v));
		// fade labels in after the series finish growing (incl. the stagger tail)
		if (animate && typeof requestAnimationFrame === 'function') {
			labels.style('transition', `opacity 300ms ease ${Math.round((animationDuration + maxDelay) * 0.5)}ms`);
			requestAnimationFrame(() => labels.style('opacity', 1));
		}
	}

	// ----- legend -----
	if (showThisLegend) drawLegend();

	function drawLegend() {
		const legend = svg.append('g').attr('class', 'rc-legend');
		const items = legend.selectAll('g').data(seriesView).join('g')
			.style('cursor', legendInteractive ? 'pointer' : 'default')
			.style('opacity', (s) => (hidden.has(s.name) ? 0.4 : 1));
		items.append('rect').attr('x', 0).attr('y', -legendFontSize + 2)
			.attr('width', legendFontSize).attr('height', legendFontSize).attr('rx', 2)
			.attr('fill', (s) => s.color);
		items.append('text').attr('x', legendFontSize + 6).attr('y', 0)
			.attr('dominant-baseline', 'alphabetic')
			.attr('fill', '#374151').style('font-size', `${legendFontSize}px`).style('font-family', fontFamily)
			.style('text-decoration', (s) => (hidden.has(s.name) ? 'line-through' : 'none'))
			.text((s) => s.name);

		if (legendInteractive) {
			items.on('click', function (event, s) {
				event.stopPropagation();
				if (hidden.has(s.name)) hidden.delete(s.name);
				else if (seriesView.length - hidden.size > 1) hidden.add(s.name);
				else return;
				drawChart(container, Object.assign({}, props, { animate: false }), dispatch);
			});
		}

		if (legendPosition === 'right') {
			const totalH = seriesView.length * legendRowH;
			let yy = margin.top + Math.max(0, (innerH - totalH) / 2);
			items.attr('transform', () => { const tr = `translate(${width - legendW + 8},${yy + legendFontSize})`; yy += legendRowH; return tr; });
		} else {
			const widths = seriesView.map((s) => legendItemW(s.name));
			const totalW = widths.reduce((a, b) => a + b, 0);
			let xx = Math.max(8, width / 2 - totalW / 2);
			const yPos = legendPosition === 'top'
				? (chartTitle ? titleFontSize + 14 : 0) + legendFontSize + 6
				: height - 8;
			items.attr('transform', (s, i) => { const tr = `translate(${xx},${yPos})`; xx += widths[i]; return tr; });
		}
	}

	// ----- grow-in animation via requestAnimationFrame -----
	if (animate && typeof requestAnimationFrame === 'function') {
		const now = () => (typeof performance !== 'undefined' && performance.now ? performance.now() : new Date().getTime());
		const t0 = now();
		// hide dots until near the end; scale radii from 0 -> full
		seriesNodes.forEach((n) => { if (n.dots) n.dots.style('opacity', 0); });
		const tick = () => {
			const elapsed = now() - t0;
			const k = easeFn(Math.max(0, Math.min(1, elapsed / animationDuration)));
			seriesNodes.forEach((n) => {
				const scaled = n.s.values.map((v) => ({ r: rScale(Math.max(0, v)) * k }));
				n.path.attr('d', radialLine(scaled));
				if (n.dots) {
					n.dots
						.attr('cx', (d) => {
							const a = angleAt(d.i);
							return cx + rScale(Math.max(0, d.v)) * k * Math.cos(a);
						})
						.attr('cy', (d) => {
							const a = angleAt(d.i);
							return cy + rScale(Math.max(0, d.v)) * k * Math.sin(a);
						})
						.style('opacity', k > 0.6 ? (k - 0.6) / 0.4 : 0);
				}
			});
			if (elapsed < animationDuration) {
				requestAnimationFrame(tick);
			} else {
				seriesNodes.forEach((n) => {
					n.path.attr('d', radialLine(n.data));
					if (n.dots) {
						n.dots
							.attr('cx', (d) => pointAt(d.i, d.v)[0])
							.attr('cy', (d) => pointAt(d.i, d.v)[1])
							.style('opacity', 1);
					}
				});
			}
		};
		requestAnimationFrame(tick);
	}
}
