# Quality requirements

PROVISIONAL: an agent wrote this on 28 December 2026. The person has not read it.

Tests hold Q1 to Q3, Q5 and Q7 today, and Q4 and Q6 in part. Q8 to Q11 are guesses, and nobody measured them. High in importance and in
risk are Q7, Q9 and Q10: they drive the architecture.

- Q1: A page with 400 issues draws its Plan in under 100 ms.
  Check: the page test "R5.x: 400 issues draw in under 100 ms". Importance low, risk low.
- Q2: Each word has a contrast of 4.5 to 1 or more, in light and dark. The number is the one of WCAG 2, level AA.
  Check: the page test "R5.d: each tab can be read in light and dark". Importance medium, risk low.
- Q3: No view scrolls to the side, from 360 to 1848 pixels.
  Check: the page test "no view of the tool needs a sideways scroll". Importance high, risk low.
- Q4: Each button that the person taps on a phone is 44 pixels high or more.
  Check: "R5.s: with 250 cards on a phone" measures the list. Some buttons outside it are 40 pixels high, and no test measures those. Importance medium,
  risk low.
- Q5: A call of the page to GitHub with no reply ends after 20 seconds and counts as no network.
  Check: the page tests "R5.l: an answer is cut at each of its calls (silence)", with a shorter limit. Importance high, risk low.
- Q6: A list of 60 new pieces with themes takes at most ten lines on a phone of 360 pixels before a theme is opened.
  Check: the page test "R5.ah: sixty pieces stay a short list". It measures one row, three lines at most, and counts the themes. The ten lines are not
  measured yet. Importance high, risk medium.
- Q7: No answer of the person is sent twice, and none is lost, with the connection cut at each call.
  Check: the page tests "R5.l: an answer is cut at each of its calls". They hold it for a yes; a dislike has no such test, and can be sent twice today: when the reply is lost, the page says "Not sent". Importance high, risk high.
- Q8: The person looks through a piece in 30 seconds or less, in the middle. That is 20 pieces in ten minutes.
  Check: the times between two taps on "Next", counted on the device of the person and sent nowhere. A guess. Importance medium, risk medium.
- Q9: A dislike becomes changed work within 24 hours in 9 of 10 cases.
  Check: the time from the comment to the next commit of the piece. A guess. Importance high, risk high.
- Q10: A second reader finds 8 of 10 hidden decisions.
  Check: ten pieces with one planted decision each. A guess. Importance high, risk high.
- Q11: The second reading of one piece costs 100,000 tokens or less.
  Check: the tokens that Claude Code names at the end of the reader. A guess: the readers of gates 1 and 2 took 80,000 to 93,000. Importance medium,
  risk high.
