# Rehearsing a £19 purchase

This is the Snip & Place checkout preview for Roxwell Consulting Ltd. It does not collect real payments. The default app keeps all exports free. Open `/?licence=preview` to try the offer. Close leaves the test in place, while Return to free preview restores normal behaviour in the same tab. Neither action deletes photos, projects or activation records.

## Existing Polar test build

Open [the combined preview](https://deploy-preview-31--cutsheettn.netlify.app/?licence=preview) on PR #31. The checkout link is specific to this preview so the back arrow returns to its welcome page. This review uses the private **Little Rule Personal Licence** in the **littlerule** sandbox. The checkout retains the original product name. Ordinary builds stay free. The hosted success page lets the customer retrieve the key. Cancelling returns to the welcome page in the checkout tab, leaving the editor open in its original tab. Test recovery while the benefit is still granted. Follow the [release checklist](release-checklist.md) before preparing a production build.

## Setup

1. In [Polar sandbox](https://sandbox.polar.sh/), create a one-off GBP product at £19 including UK VAT. Attach a dedicated [licence key benefit](https://polar.sh/docs/features/benefits/license-keys) with three activations, customer-managed deactivation, no expiry and no usage cap. Use a test prefix distinguishable from live keys.
2. Create a [hosted checkout link](https://polar.sh/docs/features/checkout/links) for just this test product. Leave the hosted success page in place. The buyer returns to their original tab with the key from the customer portal. No redirect or URL parameter unlocks exports.
3. For the test build only, supply the four public Vite values below, then rebuild. Without the complete set the offer is visible, checkout and key entry are unavailable and there are no licence requests.

| Variable | Sandbox value |
| --- | --- |
| VITE_POLAR_SANDBOX_ORGANIZATION_ID | Polar organisation UUID |
| VITE_POLAR_SANDBOX_BENEFIT_ID | UUID of the licence key benefit |
| VITE_POLAR_SANDBOX_SLUG | Organisation slug used in its public customer portal address |
| VITE_POLAR_SANDBOX_CHECKOUT_LINK | Full HTTPS sandbox checkout link without tracking parameters |

These values become public browser code. Never put an organisation access token, webhook secret or a buyer’s key in the build. The [public licence requests](https://polar.sh/docs/features/benefits/validate-license-keys) pass through three fixed Netlify rewrites to Polar’s sandbox. Test on a Netlify deploy preview. Vite on its own does not implement those rewrites.

The browser stores the sandbox key, activation ID and random browser label for that benefit in local storage. The licence service receives that key, public identifiers and the label. It receives no project or photo data. Activations are per browser profile and site address. Use the same preview address throughout testing.

## Verify before any commercial release

- Use [Polar’s test cards](https://polar.sh/docs/integrate/sandbox). Cancel first and check that the project is intact. Finish another test checkout, recover the key, activate and export. Reload and retry. Test the three tools and all file formats.
- Exercise three browser activations and a fourth rejection. Release one browser and retry. Check replacement and recovery in the portal.
- Disconnect the network and check that an error leaves work intact. Restore the connection and retry. [Refund](https://polar.sh/docs/features/refunds) with Revoke benefits selected and confirm the next personal export is blocked in test mode.
- Verify the free checks and backup separately. Never use this query parameter as a production paywall. These checks are client-side and the normal URL deliberately bypasses them. Live sales require separate deployment configuration, explicit production enforcement, approved customer terms, support, payout onboarding and end-to-end verification.
