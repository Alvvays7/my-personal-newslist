# Fact-check rules (APPROVED by owner, incl. OPINION label and tolerances)

Every news item gets one label before it goes out. The label covers the item's **main claim**. Smaller claims are listed under it.

## 1. Split the item into claims
| Type | Example | Can we check it? |
|---|---|---|
| Number | "Bitcoin slips below $47,000" | Yes, against our price data. |
| Event | "Ethereum Foundation targets 2027 for a quantum upgrade" | Yes, against the primary source (official post, filing, paper). |
| Cause | "Bitcoin is tanking **because of** quantum risk" | Only partly. We can check both halves happened, and when. We can't prove one caused the other. |
| Opinion / prediction | "Apple stock could be near a turning point" | No. Labeled OPINION, never VERIFIED. |

## 2. Labels
| Label | When |
|---|---|
| **VERIFIED** | The main claim checks out. Numbers match our data (see tolerances), AND events are confirmed by the primary source or by 2+ independent outlets that did their own reporting. |
| **PARTLY VERIFIED** | Part checks out, part doesn't or can't be checked. Always used for cause claims where the facts are true but the cause isn't proven ("timing matches, cause not proven"). |
| **UNVERIFIED** | Can't confirm: only one source, all outlets repeat the same original, anonymous sources only, paywalled and unreadable, or data not out yet. Not the same as false. |
| **DISPUTED** | Our data or the primary source contradicts it, or credible sources directly disagree. Say which part and show both. |
| **OPINION** | Predictions, price targets, "could", "might". Not checkable. Shown so the user knows it's not news. |

## 3. Number tolerances
| Claim | Matches if |
|---|---|
| Price level ("below $47,000") | True at some point on the article's date, using daily data from our source. If we only have one price per day, and the claim is about intraday moves, say "can't check intraday" -> UNVERIFIED for that number. |
| % move ("down 5% today") | Within 0.5 percentage points of our computed move for the same dates. |
| Official statistics (inflation, jobs, GDP) | Exact match to the published figure at its published precision. |
| Rounded words ("nearly halved", "doubled") | Within 10% of the implied number (halved = -45% to -55%). |

## 4. Source rules
- **Independent** = did its own reporting. Copies of the same wire story, or "according to a Reuters report", count as ONE source: the original.
- **Primary source beats everything:** the company, regulator, central bank, exchange, official statistics office, or the research paper itself.
- A social media post is only a source for "this person said this", not for whether it's true.
- If we couldn't open the article (paywall, blocked), say so. Never guess what it says.

## 5. What every check shows
1. The label.
2. One plain sentence on why.
3. Links to what it was checked against (data series with retrieval date, or the primary source).

## 6. Spike alerts (step 4)
When many stories hit at once, check the **cluster**, not each copy: count how many truly independent sources there are. "40 articles, 3 independent sources, all citing one paper" is shown that way.

## 7. Never
- Never mark something VERIFIED because many sites say it.
- Never fill a gap with an estimate.
- Never turn a check into advice (no "so you should sell").

## Worked example (how it WOULD be checked; not checked yet)
Headline: "Bitcoin is tanking amid rising quantum computing risks" (CBS News, 2026-12-03).
- Number: "tanking". Check the BTC move around Dec 3 against CoinGecko/Coinbase data.
- Cause: "amid quantum risks". Check that the quantum news happened (find the primary source: which paper or announcement). The link to the price fall can't be proven.
- Expected label if both facts hold: **PARTLY VERIFIED**, "Price fall and quantum news are both real; that one caused the other is not proven."
