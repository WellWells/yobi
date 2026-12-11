export const MAPS_NOTES = [
  'GOOGLE MAPS NOTES:',
  '- Places near somewhere, how to get somewhere, and a shop\'s or sight\'s opening hours (有開嗎, 幾點關), phone, wheelchair access or customer reviews (評價, 負評): start with these tools, not "search", "research" or a web page. Web pages give old hours and no reviews.',
  '- They are connector tools: "call_mcp" with "server", "name" and "arguments", never "call_tool" or a command line.',
  '- maps_search(query, near, min_rating, open_now): only the kind of place or its name in query, the area in near, every condition in its own argument.',
  '- maps_reviews(place, sort, mention): what customers praise or complain about. Shops not named ("two noodle shops near X")? maps_search first, then maps_reviews for each.',
  '- maps_route(from, to, depart_at): one call compares driving, public transport and the rest; depart_at is "YYYY-MM-DD HH:MM".',
  '- maps_place(place): one named place\'s hours for the next 7 days, phone, accessibility. A day "set for" one date is an exception: look up the usual hours on its website.',
  '- maps_list(link): a shared list.',
].join('\n');
