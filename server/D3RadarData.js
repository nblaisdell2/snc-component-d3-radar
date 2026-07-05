/**
 * D3RadarData — Script Include (global, accessible from all application scopes,
 * Client callable = false)
 * ---------------------------------------------------------------------------
 * Reusable transform that turns platform data into the JSON shape expected by
 * the x-2114311-radar-chart-uic component's "Data · Series" property (note: the
 * radar binds to `series`, not `data`):
 *
 *   [ { name, color?, data: [ { axis, value }, ... ] }, ... ]
 *
 * Every series shares the SAME set of axes (a profile across dimensions). This is
 * a different contract from the line/column chart's { label, value } points, so
 * the radar has its own Script Include. Four entry points:
 *   - fromAggregate(cfg)  : PIVOT — group by a series field AND an axis field;
 *                           value = metric per (series, axis).
 *   - fromFields(cfg)     : axes = several NUMERIC FIELDS aggregated per series
 *                           (e.g. avg of availability/mttr/csat per service).
 *   - fromIndicators(cfg) : each axis = a Performance Analytics indicator; one
 *                           series (latest scores) or one per breakdown element.
 *   - fromRows(rows, cfg) : reshape already-fetched { series, axis, value } rows.
 *
 * Written in ES5 for broad scoped/global compatibility (no let/const, arrow
 * functions, or template literals).
 */
var D3RadarData = Class.create();
D3RadarData.prototype = {
	initialize: function () {},

	/**
	 * Pivot a table into radar series (group by series AND axis).
	 * cfg: {
	 *   table, filter,
	 *   seriesField (each radar shape, e.g. 'cmdb_ci' / service),
	 *   axisField   (the axis labels, e.g. a category),
	 *   metric (count|sum|avg|min|max), valueField (required if metric!=count),
	 *   useDisplayValue (default true), colors
	 * }
	 */
	fromAggregate: function (cfg) {
		cfg = cfg || {};
		var table = this._str(cfg.table);
		var seriesField = this._str(cfg.seriesField);
		var axisField = this._str(cfg.axisField);
		if (!table || !seriesField || !axisField) {
			return [];
		}
		var metric = (this._str(cfg.metric) || "count").toLowerCase();
		var valueField = this._str(cfg.valueField);
		if (metric !== "count" && !valueField) {
			return [];
		}
		var useDisplay =
			cfg.useDisplayValue !== false && cfg.useDisplayValue !== "false";

		var ga = new GlideAggregate(table);
		if (this._str(cfg.filter)) {
			ga.addEncodedQuery(cfg.filter);
		}
		ga.groupBy(seriesField);
		ga.groupBy(axisField);
		if (metric === "count") {
			ga.addAggregate("COUNT");
		} else {
			ga.addAggregate(metric.toUpperCase(), valueField);
		}
		ga.query();

		var seriesOrder = [];
		var axisOrder = [];
		var axisSeen = {};
		var cells = {};
		while (ga.next()) {
			var sLabel = this._blank(
				useDisplay ? ga.getDisplayValue(seriesField) : ga.getValue(seriesField),
			);
			var aLabel = this._blank(
				useDisplay ? ga.getDisplayValue(axisField) : ga.getValue(axisField),
			);
			var value;
			if (metric === "count") {
				value = parseInt(ga.getAggregate("COUNT"), 10);
			} else {
				value = parseFloat(ga.getAggregate(metric.toUpperCase(), valueField));
			}
			if (!cells[sLabel]) {
				cells[sLabel] = {};
				seriesOrder.push(sLabel);
			}
			if (!axisSeen[aLabel]) {
				axisSeen[aLabel] = true;
				axisOrder.push(aLabel);
			}
			cells[sLabel][aLabel] = isNaN(value) ? 0 : value;
		}
		return this._emit(seriesOrder, axisOrder, cells, cfg);
	},

	/**
	 * Axes = several numeric fields, aggregated per series.
	 * cfg: {
	 *   table, filter, seriesField,
	 *   axesFields (JSON array of { field, label?, metric? } OR a comma string of
	 *               field names), metric (default for fields without one; 'avg'),
	 *   useDisplayValue (default true), colors
	 * }
	 */
	fromFields: function (cfg) {
		cfg = cfg || {};
		var table = this._str(cfg.table);
		var seriesField = this._str(cfg.seriesField);
		var axes = this._parseAxes(cfg.axesFields, cfg.metric);
		if (!table || !seriesField || !axes.length) {
			return [];
		}
		var useDisplay =
			cfg.useDisplayValue !== false && cfg.useDisplayValue !== "false";

		var ga = new GlideAggregate(table);
		if (this._str(cfg.filter)) {
			ga.addEncodedQuery(cfg.filter);
		}
		ga.groupBy(seriesField);
		var i;
		for (i = 0; i < axes.length; i++) {
			if (axes[i].metric === "count") {
				ga.addAggregate("COUNT");
			} else {
				ga.addAggregate(axes[i].metric.toUpperCase(), axes[i].field);
			}
		}
		ga.query();

		var seriesOrder = [];
		var axisOrder = [];
		for (i = 0; i < axes.length; i++) {
			axisOrder.push(axes[i].label);
		}
		var cells = {};
		while (ga.next()) {
			var sLabel = this._blank(
				useDisplay ? ga.getDisplayValue(seriesField) : ga.getValue(seriesField),
			);
			if (!cells[sLabel]) {
				cells[sLabel] = {};
				seriesOrder.push(sLabel);
			}
			for (i = 0; i < axes.length; i++) {
				var v;
				if (axes[i].metric === "count") {
					v = parseInt(ga.getAggregate("COUNT"), 10);
				} else {
					v = parseFloat(
						ga.getAggregate(axes[i].metric.toUpperCase(), axes[i].field),
					);
				}
				cells[sLabel][axes[i].label] = isNaN(v) ? 0 : v;
			}
		}
		return this._emit(seriesOrder, axisOrder, cells, cfg);
	},

	/**
	 * Each axis = a Performance Analytics indicator (latest score).
	 * cfg: {
	 *   indicators (comma string or array of sys_ids/names -> the axes),
	 *   breakdown? (sys_id -> one series per breakdown element; else a single
	 *               'Latest' series),
	 *   seriesName (single-series name; default 'Latest'),
	 *   source (auto|scores|scorecard), colors,
	 *   dateField/valueField/breakdownField/elementField overrides
	 * }
	 */
	fromIndicators: function (cfg) {
		cfg = cfg || {};
		var inds = this._resolveIndicatorList(cfg.indicators || cfg.indicator);
		if (!inds.length) {
			return [];
		}
		var axisOrder = [];
		for (var a = 0; a < inds.length; a++) {
			axisOrder.push(inds[a].name);
		}
		var breakdown = this._str(cfg.breakdown);
		var seriesOrder = [];
		var cells = {};

		if (breakdown) {
			// one series per breakdown element, each axis = an indicator
			for (var i = 0; i < inds.length; i++) {
				var pts = this._scoresBreakdown(inds[i], breakdown, cfg);
				for (var p = 0; p < pts.length; p++) {
					var el = this._blank(pts[p].label);
					if (!cells[el]) {
						cells[el] = {};
						seriesOrder.push(el);
					}
					cells[el][inds[i].name] = pts[p].value;
				}
			}
		} else {
			// single series of latest scores
			var name = this._str(cfg.seriesName) || "Latest";
			cells[name] = {};
			seriesOrder.push(name);
			for (var k = 0; k < inds.length; k++) {
				cells[name][inds[k].name] = this._latestValue(inds[k], cfg);
			}
		}
		return this._emit(seriesOrder, axisOrder, cells, cfg);
	},

	/**
	 * Reshape already-fetched rows into radar series.
	 * cfg: { seriesField, axisField, valueField, metric? (combine dups; default
	 *        sum), colors }
	 */
	fromRows: function (rows, cfg) {
		cfg = cfg || {};
		rows = rows || [];
		var seriesField = this._str(cfg.seriesField) || "series";
		var axisField = this._str(cfg.axisField) || "axis";
		var valueField = this._str(cfg.valueField) || "value";
		var metric = (this._str(cfg.metric) || "sum").toLowerCase();

		var seriesOrder = [];
		var axisOrder = [];
		var axisSeen = {};
		var cells = {};
		var counts = {};
		for (var i = 0; i < rows.length; i++) {
			var r = rows[i] || {};
			var sLabel = this._blank(this._readField(r, seriesField));
			var aLabel = this._blank(this._readField(r, axisField));
			if (sLabel === "(empty)" || aLabel === "(empty)") {
				continue;
			}
			var v = parseFloat(this._readField(r, valueField));
			if (isNaN(v)) {
				v = metric === "count" ? 1 : 0;
			}
			if (!cells[sLabel]) {
				cells[sLabel] = {};
				counts[sLabel] = {};
				seriesOrder.push(sLabel);
			}
			if (!axisSeen[aLabel]) {
				axisSeen[aLabel] = true;
				axisOrder.push(aLabel);
			}
			if (cells[sLabel][aLabel] === undefined) {
				cells[sLabel][aLabel] = metric === "count" ? 1 : v;
				counts[sLabel][aLabel] = 1;
			} else {
				if (metric === "count") {
					cells[sLabel][aLabel] += 1;
				} else if (metric === "min") {
					cells[sLabel][aLabel] = Math.min(cells[sLabel][aLabel], v);
				} else if (metric === "max") {
					cells[sLabel][aLabel] = Math.max(cells[sLabel][aLabel], v);
				} else {
					cells[sLabel][aLabel] += v;
				}
				counts[sLabel][aLabel]++;
			}
		}
		if (metric === "avg") {
			for (var s in cells) {
				if (cells.hasOwnProperty(s)) {
					for (var ax in cells[s]) {
						if (cells[s].hasOwnProperty(ax)) {
							cells[s][ax] = cells[s][ax] / counts[s][ax];
						}
					}
				}
			}
		}
		return this._emit(seriesOrder, axisOrder, cells, cfg);
	},

	// ----- internals -------------------------------------------------------

	/** Assemble the series array over the full (union) axis set; missing => 0. */
	_emit: function (seriesOrder, axisOrder, cells, cfg) {
		var parsedColors = this._parseColors(cfg.colors);
		var out = [];
		for (var k = 0; k < seriesOrder.length; k++) {
			var sLabel = seriesOrder[k];
			var data = [];
			for (var ai = 0; ai < axisOrder.length; ai++) {
				var ax = axisOrder[ai];
				var v = cells[sLabel] ? cells[sLabel][ax] : undefined;
				data.push({ axis: String(ax), value: v === undefined ? 0 : v });
			}
			var entry = { name: String(sLabel), data: data };
			var color = this._colorFor(parsedColors, sLabel, k);
			if (color) {
				entry.color = color;
			}
			out.push(entry);
		}
		return out;
	},

	/** Parse axesFields into [ { field, label, metric } ]. */
	_parseAxes: function (axesFields, defaultMetric) {
		var dm = (this._str(defaultMetric) || "avg").toLowerCase();
		var out = [];
		if (!axesFields) {
			return out;
		}
		var arr = axesFields;
		if (typeof axesFields === "string") {
			var s = axesFields.replace(/^\s+|\s+$/g, "");
			if (!s) {
				return out;
			}
			try {
				arr = JSON.parse(s);
			} catch (e) {
				arr = s.split(",");
			}
		}
		if (Object.prototype.toString.call(arr) !== "[object Array]") {
			return out;
		}
		for (var i = 0; i < arr.length; i++) {
			var item = arr[i];
			if (typeof item === "string") {
				var f = item.replace(/^\s+|\s+$/g, "");
				if (f) {
					out.push({ field: f, label: f, metric: dm });
				}
			} else if (item && typeof item === "object" && item.field) {
				out.push({
					field: this._str(item.field),
					label: this._str(item.label) || this._str(item.field),
					metric: (this._str(item.metric) || dm).toLowerCase(),
				});
			}
		}
		return out;
	},

	// ----- PA internals ----------------------------------------------------

	_resolveIndicator: function (idOrName) {
		idOrName = this._str(idOrName);
		if (!idOrName) {
			return null;
		}
		var gr = new GlideRecord("pa_indicators");
		if (/^[0-9a-f]{32}$/i.test(idOrName)) {
			if (gr.get(idOrName)) {
				return { sysId: gr.getUniqueValue(), name: gr.getValue("name") };
			}
			return { sysId: idOrName, name: idOrName };
		}
		gr.addQuery("name", idOrName);
		gr.setLimit(1);
		gr.query();
		if (gr.next()) {
			return { sysId: gr.getUniqueValue(), name: gr.getValue("name") };
		}
		return null;
	},

	_resolveIndicatorList: function (val) {
		var out = [];
		if (!val) {
			return out;
		}
		var arr =
			Object.prototype.toString.call(val) === "[object Array]"
				? val
				: ("" + val).split(",");
		for (var i = 0; i < arr.length; i++) {
			var token = this._str(arr[i]);
			if (!token) {
				continue;
			}
			var r = this._resolveIndicator(token);
			if (r) {
				out.push(r);
			}
		}
		return out;
	},

	_latestValue: function (ind, cfg) {
		var src = (this._str(cfg.source) || "auto").toLowerCase();
		var v = null;
		if (src !== "scorecard") {
			v = this._scoresLatest(ind, cfg);
		}
		if (src === "scorecard" || (src === "auto" && v === null)) {
			v = this._scorecardLatest(ind, cfg);
		}
		return v === null || isNaN(v) ? 0 : v;
	},

	_scoresLatest: function (ind, cfg) {
		var dateCol = this._str(cfg.dateField) || "date";
		var valCol = this._str(cfg.valueField) || "value";
		var gr = new GlideRecord("pa_scores");
		gr.addQuery("indicator", ind.sysId);
		gr.addNullQuery(this._str(cfg.breakdownField) || "breakdown");
		gr.orderByDesc(dateCol);
		gr.setLimit(1);
		gr.query();
		if (gr.next()) {
			var v = parseFloat(gr.getValue(valCol));
			return isNaN(v) ? 0 : v;
		}
		return null;
	},

	_scorecardLatest: function (ind, cfg) {
		try {
			var sc = new PAScorecard();
			sc.addParam("uuid", ind.sysId);
			sc.addParam("display_value", "true");
			sc.query();
			var last = null;
			while (sc.hasNext()) {
				sc.next();
				var v;
				try {
					v = parseFloat(sc.getScore());
				} catch (e) {
					v = NaN;
				}
				if (!isNaN(v)) {
					last = v;
				}
			}
			return last;
		} catch (e2) {
			return null;
		}
	},

	_scoresBreakdown: function (ind, breakdown, cfg) {
		var dateCol = this._str(cfg.dateField) || "date";
		var valCol = this._str(cfg.valueField) || "value";
		var bdCol = this._str(cfg.breakdownField) || "breakdown";
		var elCol = this._str(cfg.elementField) || "element";
		var latest = "";
		var g1 = new GlideRecord("pa_scores");
		g1.addQuery("indicator", ind.sysId);
		g1.addQuery(bdCol, breakdown);
		g1.orderByDesc(dateCol);
		g1.setLimit(1);
		g1.query();
		if (g1.next()) {
			latest = g1.getValue(dateCol);
		}
		if (!latest) {
			return [];
		}
		var out = [];
		var gr = new GlideRecord("pa_scores");
		gr.addQuery("indicator", ind.sysId);
		gr.addQuery(bdCol, breakdown);
		gr.addQuery(dateCol, latest);
		gr.query();
		while (gr.next()) {
			var v = parseFloat(gr.getValue(valCol));
			out.push({ label: gr.getDisplayValue(elCol), value: isNaN(v) ? 0 : v });
		}
		return out;
	},

	// ----- shared helpers --------------------------------------------------

	_parseColors: function (colors) {
		if (!colors) {
			return null;
		}
		if (typeof colors === "string") {
			var s = colors.replace(/^\s+|\s+$/g, "");
			if (!s) {
				return null;
			}
			try {
				colors = JSON.parse(s);
			} catch (e) {
				colors = s.split(",");
				for (var i = 0; i < colors.length; i++) {
					colors[i] = colors[i].replace(/^\s+|\s+$/g, "");
				}
			}
		}
		if (Object.prototype.toString.call(colors) === "[object Array]") {
			return { type: "array", value: colors };
		}
		if (typeof colors === "object") {
			return { type: "map", value: colors };
		}
		return null;
	},

	_colorFor: function (parsed, label, index) {
		if (!parsed) {
			return null;
		}
		if (parsed.type === "array") {
			if (!parsed.value.length) {
				return null;
			}
			return parsed.value[index % parsed.value.length];
		}
		if (parsed.type === "map") {
			return parsed.value[label] || null;
		}
		return null;
	},

	_readField: function (obj, field) {
		if (!field) {
			return "";
		}
		var v = obj[field];
		if (v && typeof v === "object") {
			if (typeof v.getDisplayValue === "function") {
				return v.getDisplayValue();
			}
			if (v.displayValue !== undefined) {
				return v.displayValue;
			}
			if (v.value !== undefined) {
				return v.value;
			}
		}
		return v === undefined || v === null ? "" : v;
	},

	_str: function (v) {
		return v === undefined || v === null
			? ""
			: ("" + v).replace(/^\s+|\s+$/g, "");
	},

	_blank: function (v) {
		var s = v === undefined || v === null ? "" : "" + v;
		return s === "" ? "(empty)" : s;
	},

	type: "D3RadarData",
};
