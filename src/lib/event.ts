/**
 * Event details shown in the page header and browser title.
 * ONE·26 is on 26 January 2027 at St. Michael's Parish Hall, Vazhakkala; gates open at 5:30 pm.
 * `venue` and `hall` are joined as "venue · hall" on the ticket, so `hall` carries the locality.
 */
export const EVENT = {
  name: "Rekindle",
  date: "Tuesday 26 January 2027",
  venue: "St. Michael's Parish Hall",
  /** Short forms used on the seat map and the digital ticket. Keep in step with `date`. */
  weekdayDate: "Tue · 26 Jan 2027",
  shortDate: "26 Jan",
  longDate: "26 January 2027",
  hall: "Vazhakkala",
  /** One-line place for pages and the footer. */
  place: "St. Michael's Parish Hall, Vazhakkala",
  /** Per-person entry fee shown in copy; the charged price comes from the Tiers admin page. */
  entryFee: "from ₹300",
  gatesOpen: "5:30 pm",
  /** Full postal address, as Google Maps lists it. */
  address: "Civil Line Road, Chembumukku, Vazhakkala, Kochi, Kerala 682021",
  /**
   * Opens the hall's own Google Maps listing in the app or the browser. The place ID pins the exact
   * hall; without it, or the city, Google can pick a St. Michael's hall in another country.
   */
  mapLink:
    "https://www.google.com/maps/search/?api=1&query=St.%20Michael%27s%20Parish%20Hall%2C%20Civil%20Line%20Road%2C%20Chembumukku%2C%20Vazhakkala%2C%20Kochi%2C%20Kerala%20682021%2C%20India&query_place_id=ChIJxyVFrP0MCDsRmx4L7ljsS1k",
  /** What the embedded map searches for. Keep the full address: the hall's name alone is not unique. */
  mapQuery: "St. Michael's Parish Hall, Civil Line Road, Chembumukku, Vazhakkala, Kochi, Kerala 682021, India",
} as const;

/** Organiser contact details, shown in the footer and wherever a guest may need help. */
export const CONTACT = {
  /** E.164, for tel: links. */
  phone: "+917909191060",
  phoneDisplay: "+91 79091 91060",
  instagram: "https://www.instagram.com/christosmarthomachurch_kknd/",
  instagramHandle: "@christosmarthomachurch_kknd",
} as const;
