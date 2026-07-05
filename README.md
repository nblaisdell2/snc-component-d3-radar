# D3 Radar Chart — UI Builder custom component

A configurable D3 chart for ServiceNow UI Builder.

- **Component tag:** `x-2114311-radar-chart-uic`
- **Scope:** `x_2114311_radar_0`
- **Renderer:** Seismic (`@servicenow/ui-renderer-snabbdom`) + D3 v7

## Develop & deploy

```bash
npm install
snc ui-component develop --open
snc ui-component deploy
```

Fill in the property list (`now-ui.json` + `index.js` defaults) and the D3 rendering
(`src/x-2114311-radar-chart-uic/chart.js`), then document the properties and events here.
