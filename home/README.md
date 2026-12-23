# dadskeleton.com/courius

`worker.js` shows the published suite at `dadskeleton.com/courius`, with Courius as the front page. It is a small Cloudflare Worker that fetches each file from GitHub Pages, so **whatever is merged into `main` appears at both addresses** and there is nothing to deploy again. It handles `/courius` and `/courius/...` only; every other page of dadskeleton.com keeps coming from the site's own host.

| Address | Shows |
| --- | --- |
| `/courius/` | Courius |
| `/courius/index.html` | all the tools |
| `/courius/mailbox` | the co-writing mailbox (`../mailbox`) |

## Setting it up

The domain's DNS must be in your Cloudflare account, with the proxy (orange cloud) on for `dadskeleton.com`. **The record must be a CNAME** to the main site's host (`custom-domains.chatgpt.site`), not the A records that ChatGPT Sites suggests: with A records Cloudflare hands visitors straight to that host and never looks at the routes here ([why](https://developers.cloudflare.com/cloudflare-for-platforms/cloudflare-for-saas/saas-customers/how-it-works/)). Email obfuscation is off for the domain, so the main site's pages arrive unchanged.

```bash
cd home && npx wrangler deploy
cd ../mailbox && npx wrangler deploy
```

This was done on 23 December 2026. For another address, change it in one go in:

1. `COURIUS_HOME` in `../courius-move.js`: `https://dadskeleton.com/courius/`. The old address then offers to bring people's scripts along.
2. `COURIUS_MAILBOX` in `../courius-mailbox.js`: `https://dadskeleton.com/courius/mailbox`.
3. A new cache name in `../sw.js`.

To undo it, delete the Workers `courius-home` and `courius-mailbox` in the Cloudflare dashboard. The suite stays at its GitHub address either way.

## Good to know

- Use `/courius/`, with the slash, in links. Cloudflare matches the path without it only when nothing follows, so the main site itself has to send `/courius?...` (Facebook and others add such things) on to `/courius/?...`.
- The routes are exact on purpose. The main site has pages such as `/courius-gallery/`, which `/courius*` would catch.
- The main site used to redirect `/courius/` to `/courius` for good. Browsers that remember this would go round in circles; `enter()` in `worker.js` stops that.
- Browsers keep saved work apart for each address. `courius-move.js` hands it from the old one to the new one, from window to window, and never replaces a script that is already there.
- Cloudflare's free plan allows 100,000 requests a day for all Workers together. Opening Courius for the first time takes about 115, later about 30. The mailbox counts too.
- Pages of dadskeleton.com share browser storage with Courius, as they are one address. Only put scripts you trust on that site.
