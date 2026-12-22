# Resell Higher

Estimate resale value from a shared photo scan or calculate profit using your own prices.

## Connect

Add https://resellhigher.com/mcp as a Streamable HTTP server in your MCP client. No API key is required. The server exposes one tool, `value_item`. See the [setup guide](https://resellhigher.com/ai-info#assistant) and [privacy policy](https://resellhigher.com/privacy).

## Use a photo

Call `value_item` with `{}` to get the [scanner link](https://resellhigher.com/scan#assistant). Complete the scan in your browser. Choose **Share with an assistant**, then **Create one-use code**. Give the code only to the assistant you want to receive the estimate. Pass it as `scan_code` within ten minutes of the scan. Redeeming the code consumes it. The connector returns the estimate without the photo.

The first web estimate per browser is free while capacity lasts. Additional scans require Pro.

## Calculate profit

Try the following arguments without a scan. All amounts are in US dollars.

```json
{"resale_price":80,"asking_price":25,"selling_costs":15}
```

The estimated profit is $40. For a shared estimate, replace `resale_price` with `scan_code`. Include both cost fields together or omit both when sharing a scan.

## Source

`connector.mjs` contains the public protocol handler for MCP and the [JSON API](https://resellhigher.com/openapi.json). The hosted service supplies the private scan redemption backend through `access.consumeScan`. This repository excludes the app, image analysis, pricing engine and storage. To connect, use the hosted endpoint above.
