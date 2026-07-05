# server/

Platform-side sources for binding real data to the **D3 Radar Chart** component.
Create these as records on the instance — they are NOT shipped by
`snc ui-component deploy`; the `server/` files are the version-controlled source.

The component binds to the **`series`** property (not `data`):
`[ { name, color?, data: [ { axis, value } ] } ]` — every series shares the SAME
set of axes (a profile across dimensions). This is a different contract from the
line/column chart's `{ label, value }` points, so the radar has its own Script
Include, **`D3RadarData`**.

| File | What it is |
|---|---|
| `D3RadarData.js` | Script Include — `fromAggregate()`, `fromFields()`, `fromIndicators()`, `fromRows()` |
| `d3-radar-data.transform.js` | Table pivot / fields data resource script |
| `d3-radar-data.properties.json` | Table inputs (bare array) |
| `d3-radar-data-pa.transform.js` | Performance Analytics indicators data resource script |
| `d3-radar-data-pa.properties.json` | PA inputs (bare array) |
| `sanity-test.background.js` | Logs the series JSON to verify the shape |

## Two data brokers — why

A radar profile can be sourced two ways:

- **`d3-radar-data`** (table): two shapes from one Script Include —
  - **Pivot** (`fromAggregate`, default): group by a **series field** and an
    **axis field**; value = metric per (series, axis). Same two-field grouping as
    the heatmap, re-emitted as series→axis→value.
  - **Fields** (`fromFields`): each axis is a different **numeric field**
    aggregated per series (e.g. avg of availability/MTTR/CSAT per service). Set
    `axesFields` and switch the transform body to `fromFields(input)`.
- **`d3-radar-data-pa`** (Performance Analytics): each axis = an **indicator**;
  one 'Latest' shape of the latest scores, or one shape per breakdown element —
  the exact "Service Health Scorecard" use case.

Create whichever you need (or both). Each broker needs its **own** execute ACL.

## Setup (one time)

1. **Create the Script Include.** *System Definition → Script Includes → New*.
   Name it `D3RadarData`, **Accessible from = All application scopes**,
   **Client callable = false**, paste `D3RadarData.js`. Save.
2. **Create the Transform data resource(s).** In UI Builder: **Add data resource →
   Transform**, **Mutates server data** unchecked. Paste the matching
   `*.transform.js` into **Script** and the matching **bare JSON array**
   (`*.properties.json`) into **Properties** (must be just the `[ … ]` array). For
   the field-per-axis form, change the table transform body to
   `return new global.D3RadarData().fromFields(input);`.
3. **Create the execute ACL** (required — else "ACL failed for databroker"):
   broker **sys_id** from `sys_ux_data_broker_transform.list`; elevate to
   **security_admin**; **System Security → Access Control (ACL) → New**: Type =
   `ux_data_broker`, Operation = `execute`, Name = the broker sys_id (padlock →
   free text), Active = true, one permissive criterion (e.g. `UserIsAuthenticated`).

## Bind it

In UI Builder, set the component's **Data · Series** property to
`@data.<resource_name>.output` (e.g. `@data.d3_radar_data.output`).

## Entry-point inputs

- `fromAggregate(cfg)`: `table`, `filter`, `seriesField`, `axisField`, `metric`
  (count/sum/avg/min/max), `valueField`, `useDisplayValue`, `colors`.
- `fromFields(cfg)`: `table`, `filter`, `seriesField`, `axesFields` (JSON list of
  `{ field, label?, metric? }` or comma string), `metric` (default), `colors`.
- `fromIndicators(cfg)`: `indicators` (list → axes), `breakdown?` (→ one series per
  element), `seriesName`, `source`, `colors`, `pa_scores` field overrides.
- `fromRows(rows, cfg)`: `seriesField`, `axisField`, `valueField`, `metric`
  (combine dups; default sum), `colors`.

## Verify

Run `sanity-test.background.js` in *Scripts - Background* (Global scope) to log
the series JSON before wiring it into a page.

> These are **platform records** (Script Include / data resources / ACLs), not
> part of the component bundle. The `server/` files are the version-controlled
> source.
