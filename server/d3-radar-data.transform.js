/**
 * Script for the "D3 Radar Data" Transform data resource
 * (table: sys_ux_data_broker_transform, "Mutates server data" = false).
 *
 * Paste this into the data resource's Script field. `input` is an object whose
 * keys are the data resource's Properties (see d3-radar-data.properties.json).
 * The returned value is the data resource output, bound in UI Builder via
 *   @data.<data_resource_name>.output
 * to the component's "Data · Series" property (the radar binds to `series`).
 *
 * Default: PIVOT a table by a series field AND an axis field (fromAggregate). To
 * instead make each axis a separate NUMERIC FIELD aggregated per series, set
 * `axesFields` and change the body to:
 *   return new global.D3RadarData().fromFields(input);
 *
 * Logic lives in the global D3RadarData Script Include.
 */
function transform(input) {
	return new global.D3RadarData().fromAggregate(input);
}
