/**
 * Script for the "D3 Radar Data (PA)" Transform data resource
 * (table: sys_ux_data_broker_transform, "Mutates server data" = false).
 *
 * Turns a set of Performance/Platform Analytics indicators into the radar's
 * series JSON: each axis is an indicator. With no breakdown you get one 'Latest'
 * series of the indicators' latest scores; with a breakdown you get one series
 * per breakdown element (a "scorecard" overlay). `input` keys are the data
 * resource's Properties (see d3-radar-data-pa.properties.json). Bind the output
 * in UI Builder via @data.<data_resource_name>.output to "Data · Series".
 *
 * Logic lives in the global D3RadarData Script Include (fromIndicators).
 */
function transform(input) {
	return new global.D3RadarData().fromIndicators(input);
}
