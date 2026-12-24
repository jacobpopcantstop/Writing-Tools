# The Courius mailbox

Keeps the changes to a shared script until your co-writers open it, and passes them on live where browsers cannot connect directly. One file, `worker.js`, running in your own Cloudflare account.

## What it can see

Every script has its own box. The box's name and the key that locks its contents are both worked out from the invite link, in the browser, and cannot be worked out from each other. The mailbox knows the name of the box, how big each change is, when it came, and the network address of whoever is connected, as any web server does. It never gets the key, the script, the title or anyone's name.

Anyone with the invite link can read and write the box. A box nobody opens for 90 days is emptied. Every writer keeps a full copy in their own browser, so an empty box fills again the next time one of them opens the script.

## View-only links

A view-only link uses a second kind of box, at `/show/`. It holds one thing: how the script looks right now, scrambled with a key that is part of the link. Co-writers never read from it, so nothing in it can reach the script.

Only co-writers can write to it. The box's name is a print (SHA-256) of a secret worked out from the invite key. Whoever sends the secret may write; from everybody else the mailbox takes nothing. The link holds the name and the reading key, and neither leads back to the secret or the invite. Up to 200 people can read at once, and co-writers always get in.

Turning the link off empties the box and sends the readers away. Someone who was reading may of course have kept a copy.

## Setting it up

It runs at `https://dadskeleton.com/courius/mailbox` since 23 December 2026. To set it up again, or somewhere else:

You need a free Cloudflare account and Node.js.

```bash
cd mailbox
npx wrangler deploy
```

The first time, this opens a browser to sign in. The mailbox then answers at `https://dadskeleton.com/courius/mailbox`, the address in `wrangler.jsonc`. Put it between the quotes of `COURIUS_MAILBOX` at the top of `../courius-mailbox.js`, raise the cache name in `../sw.js`, and publish the site.

Without a domain in Cloudflare, remove `routes`, set `workers_dev` to `true` and `BASE` to an empty text, and use the `workers.dev` address that the command prints.

`ORIGINS` in `wrangler.jsonc` lists the sites whose pages may use the mailbox. Add yours if Courius does not run on the one that is there.

## Cost

It is made for the free plan. Idle connections sleep, typing is sent in batches, and old changes are packed into one. When a day's free allowance is used up, Cloudflare answers with errors until the next day and sends no bill. Courius then goes on with direct connections and shared folders, and delivers the rest later.

To switch it off for good, empty `COURIUS_MAILBOX` and delete the Worker in the Cloudflare dashboard.
