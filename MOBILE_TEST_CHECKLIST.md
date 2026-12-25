# Manual test checklist (on a phone, on the deployed site)

Use two Google accounts (A and B) for store owners and a third for the shopper.
Tick only what you actually saw work.

## Google login
- [ ] Sign in as A on storva.online
- [ ] Sign out and sign in again; refresh the page and stay signed in
- [ ] Sign in from a store subdomain and return to that store
- [ ] Legal pages show your business name, email, phone and address

## Two-store isolation
- [ ] A creates store A with a product; B creates store B with a product
- [ ] Each sees only their own products, orders, customers, coupons, reviews
- [ ] Store A's subdomain never shows store B's products or cart
- [ ] A shopper's order in A does not appear in B
- [ ] A cannot open store B by editing the address

## Image upload
- [ ] Upload a photo from the camera and from the gallery
- [ ] **Save the product** and see the photo on the storefront
- [ ] Edit that product and save again
- [ ] Restart the backend; the photo still loads

## COD
- [ ] Add to cart, check out with COD, order appears for the owner
- [ ] Stock goes down; cancel restores it
- [ ] Owner moves it to delivered; invoice opens

## Razorpay (test keys, see DEPLOY.md section 7)
- [ ] Successful test payment marks the order paid
- [ ] Cancelled payment does not mark it paid; retry works
- [ ] Pay, then close the browser at once; the order still becomes paid (webhook)
- [ ] Refund from the owner's order screen; status becomes refunded
- [ ] Razorpay dashboard shows the webhook deliveries as 200
- [ ] Buy a plan; then repeat and close the browser after paying: the plan still activates
- [ ] Switch to live keys and set RAZORPAY_ALLOW_TEST_KEYS=false

## AI (needs GEMINI_API_KEY and a paid or trial plan)
- [ ] Generate from a name and from a photo; credits go down
- [ ] Free plan shows AI locked
- [ ] Without the key, plan screens say "Coming soon"

## WhatsApp upload (needs a paid or trial plan)
- [ ] Settings shows the STORVA number; "Open WhatsApp" fills in the LINK code
- [ ] Send the code, get the confirmation, Settings shows your number
- [ ] Send a photo with a price, reply YES, product appears with its photo
- [ ] Edit that product in the app and save

## Cart reminders and reviews
- [ ] Turn reminders on (1 hour); tick the box at checkout and leave
- [ ] One email arrives; its link opens the cart on the same phone
- [ ] Unsubscribe link works; no further email
- [ ] No email when you order before the delay ends
- [ ] Review a delivered order; approve it; it shows with the average rating
- [ ] A rejected review does not show
