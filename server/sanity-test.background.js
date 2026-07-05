/**
 * Sanity test for the D3RadarData Script Include.
 * Run in System Definition → Scripts - Background (Global scope) AFTER creating
 * the D3RadarData Script Include. Logs the series JSON so you can confirm the
 * shape (every series shares the same axes) before wiring it in.
 */
(function () {
	var api = new global.D3RadarData();

	gs.info("--- fromAggregate: pivot (assignment_group x category, count) ---");
	gs.info(
		JSON.stringify(
			api.fromAggregate({
				table: "incident",
				seriesField: "assignment_group",
				axisField: "category",
				metric: "count",
				useDisplayValue: true,
			}),
			null,
			2,
		),
	);

	gs.info("--- fromFields: axes = several numeric fields per series ---");
	gs.info(
		JSON.stringify(
			api.fromFields({
				table: "incident",
				seriesField: "assignment_group",
				axesFields: [
					{ field: "reassignment_count", label: "Reassignments", metric: "avg" },
					{ field: "reopen_count", label: "Reopens", metric: "avg" },
					{ field: "business_duration", label: "Avg duration", metric: "avg" },
				],
			}),
			null,
			2,
		),
	);

	gs.info("--- fromRows: reshape {svc, axis, val} objects ---");
	var rows = [
		{ svc: "Email", axis: "Availability", val: 99 },
		{ svc: "Email", axis: "CSAT", val: 88 },
		{ svc: "CRM", axis: "Availability", val: 95 },
		{ svc: "CRM", axis: "CSAT", val: 74 },
	];
	gs.info(
		JSON.stringify(
			api.fromRows(rows, { seriesField: "svc", axisField: "axis", valueField: "val" }),
			null,
			2,
		),
	);

	// PA example (uncomment and set real indicators):
	// gs.info(JSON.stringify(api.fromIndicators({
	//   indicators: 'Availability,MTTR,CSAT,SLA attainment'
	// }), null, 2));
})();
