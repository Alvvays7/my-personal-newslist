# Receipts verdict rules (APPROVED by owner, 2026-12-12)

For claim cards ("is this true?"). News labels stay in FACTCHECK.md; these are the six card verdicts.

## 1. Split the claim
- **Number:** how much ("down 50%", "doubled").
- **Window:** from when to when (stated or implied, e.g. "since the war started").
- **Cause:** "because of X" (if any).
- **Thing measured:** which real series matches the words. If no free named series measures it -> CAN'T TELL.

## 2. Verdicts
| Verdict | When |
|---|---|
| **TRUE** | Number within tolerance (FACTCHECK.md section 3) for the claim's own window, AND the long-range picture doesn't change the meaning. |
| **MOSTLY TRUE** | Right direction and close: actual is 75%+ of the claimed size but outside tolerance. Also used when the claim **understates** (reality is bigger); the card says so. |
| **MISLEADING** | The number can be found, but the picture is wrong: a cherry-picked window (a longer range tells a different story), a peak shown as if it were today, or a cause the timing contradicts (most of the move happened before the cause). |
| **MOSTLY FALSE** | Right direction, but actual is only 50-75% of the claimed size. |
| **FALSE** | Wrong direction, or under 50% of the claimed size. |
| **CAN'T TELL** | No free named series measures the claim, or the claim is only about a cause that data can't test. |

## 3. Cause claims
- Data can't prove a cause. If the timing fits, judge the number only and say "cause not proven".
- If the timing contradicts it (most of the move came before the cause), that's MISLEADING.

## 4. Every card shows
Verdict, one plain sentence, a chart with the claim marked, the long range by default (claimed window highlighted),
series name, source, date retrieved, what the series measures and does not. Every number recomputed by code (verify.mjs).
