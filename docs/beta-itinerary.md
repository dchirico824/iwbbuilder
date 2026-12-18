# Beta digital itinerary (magazine)

Peter, Dec 18 2026: a premium, magazine-style digital itinerary built beside Sugati's
(`italy-with-bella.my.site.com/digitalitinerary/?id=…`), which stays the one clients get.

- Route: `/itinerary-beta/[tripId]`, linked from the Preview tab ("Beta itinerary (magazine)").
  Staff-only for now: it sits behind the app's sign-in. A public client link is a separate decision.
- Data: the same client-visible lines as the Preview tab (`loadPreviewLines` → `lib/preview.ts`),
  shaped by `lib/magazine.ts` into chapters (runs of days in one city), stays, days and the
  recommendations ("little black book"). No prices, no internal notes. Read-only: writes nothing.
- Intro letter = the trip's Your Journey summary as it stands; consultant = the trip owner's first name.
- Photos = each line's first Supplier Booking Image through `/api/line-image` (same as Preview).
- Two layouts with a Scroll | Magazine switch (remembered per browser). Magazine uses
  `page-flip` 2.0.7 (MIT): spreads on wide screens, single pages on phones, covers peel like paper.
  Pages are a fixed size. Before the book opens, each page is laid out at the size the reader will
  see: a page that fits with slightly smaller type keeps it, otherwise its list (a day's items, a
  black-book group, a hotel's or the letter's paragraphs) runs on to a "continued" page with a
  small running head. Nothing is ever hidden or clamped; after a resize, shrink steps (t1–t5) only
  make type and photos smaller. A full-screen button sits in the top bar where the browser allows it
  (not iPhone Safari, which only does full screen for video).
- Phones open in Scroll, tablets/computers in Magazine, unless the reader picked one.
- Client-facing words are English whatever the staff member's locale (`en.betaItinerary`).
- Prototype it came from: /mnt/project-files/digital-itinerary/ (project files).
