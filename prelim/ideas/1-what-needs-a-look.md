# Each waiting row says what needs a proper look

A draft. Nobody has asked for it to be built, and no issue is filed.

**What it is.** The list of what waits for you gets a few facts on each row, so that you see at once which one needs a proper look.

**What changes for you.**

- A row can say: "changes a contract · 4 times not as you blessed it · 1 check not met · 66 files".
- A row with nothing on it has none of these. It can still be wrong.
- It gives no grade such as "risk: high". Only an agent could give that, about its own work.

**What you decide.** Your yes starts the build. The result comes to you once more. Nothing else to decide.

## Would I do it?

Yes, first of the three. It is small, it guesses nothing, and it helps on each day with many rows.

## The smallest form

Four facts, which the text of an issue holds already. The page has read it anyway, so no request is added.

| Fact | From | Shown when |
| --- | --- | --- |
| changes a contract | row D2 of the Design | it says yes |
| not as you blessed it | the rows of Deviations | there is one |
| a check not met | rows of the Implementation that are not "yes" | there is one |
| files | the list `### Changes`, which the tool writes at the hand-in | there are more than 20 |

The order of the list stays as it is.

What it would say today, for the ten results that wait in SE:

| Issue | Line |
| --- | --- |
| #3028 | nothing |
| #2918 | changes a contract · 1 time not as you blessed it |
| #2914, #2904 | 5 times not as you blessed it |
| #2760 | changes a contract · 4 times not as you blessed it · 1 check not met |
| #2543 | changes a contract · 4 times not as you blessed it |
| #2512, #2503 | 3 times not as you blessed it |
| #2490 | 3 times not as you blessed it · 1 check not met |
| #2475 | changes a contract · 2 times not as you blessed it · 1 check not met |

So 9 of 10 rows say something. Read alone, "not as you blessed it" does not divide them; "contract" and "check not met" do. The build should try the line with only these two and the files.

## What CodeRabbit does

It shows an effort from 1 to 5, from the number of files, the kind of the change and how complex it is, and a risk from Minimal to Critical, from what its reader found. It gives no formula for either. There the reader is another party than the writer. Here a grade would need a second agent for each result. The setting of #58 has such a reader: if that is switched on, its word can stand on this line, and costs nothing more.

## What it costs in code

About 25 lines for a pure function beside `bottomLine` in `src/template/checks.js`, about 15 in the page, one line in the SPEC, and three tests. No model, no request, no setting. An estimate, not tried.

## What can go wrong

- Older results have no list of files: then that fact is missing, and the row looks smaller than it is. The line must say "size not known" there.
- A worker who hides a deviation makes its row look small. The check of `where` and of the contracts finds some of that at the hand-in, not all.
