/**
 * Built-in sample data so the component renders on drop, before `series` is bound.
 * Shape: Array<{ name, color?, data: Array<{ axis, value }> }>
 *
 * Each series compares an IT service across the same set of scorecard axes
 * (0-100 scale). The radar overlays them so strengths/gaps are easy to read.
 */
export const SAMPLE_SERIES = [
	{
		name: 'Email Service',
		color: '#2E93fA',
		data: [
			{ axis: 'Availability', value: 99 },
			{ axis: 'MTTR', value: 72 },
			{ axis: 'Backlog', value: 64 },
			{ axis: 'CSAT', value: 88 },
			{ axis: 'Change Success', value: 81 },
			{ axis: 'SLA Attainment', value: 94 }
		]
	},
	{
		name: 'CRM Platform',
		color: '#66DA26',
		data: [
			{ axis: 'Availability', value: 95 },
			{ axis: 'MTTR', value: 58 },
			{ axis: 'Backlog', value: 79 },
			{ axis: 'CSAT', value: 74 },
			{ axis: 'Change Success', value: 90 },
			{ axis: 'SLA Attainment', value: 86 }
		]
	},
	{
		name: 'VPN Gateway',
		color: '#E91E63',
		data: [
			{ axis: 'Availability', value: 88 },
			{ axis: 'MTTR', value: 84 },
			{ axis: 'Backlog', value: 52 },
			{ axis: 'CSAT', value: 67 },
			{ axis: 'Change Success', value: 76 },
			{ axis: 'SLA Attainment', value: 79 }
		]
	}
];
