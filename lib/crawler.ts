const CRAWLER =
  /bot|crawl|spider|slurp|facebookexternalhit|facebot|twitterbot|telegrambot|whatsapp|slackbot|discordbot|linkedinbot|pinterest|skypeuripreview|embedly|quora|outbrain|applebot|bingpreview|google-inspectiontool|preview/i;

export function isCrawlerRequest(request: Request) {
  const ua = request.headers.get("user-agent") ?? "";
  return CRAWLER.test(ua);
}
