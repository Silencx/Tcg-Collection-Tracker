# Style and writing rules

Read this before you add or change anything a person sees. Every rule comes from something
that went wrong in this app before. `docs/design-language.md` is about looks and where ideas
came from; this file is about words, and about where things go.

## Words

1. **One line of help at most, about 12 words.** No line at all when the title or the button
   already says it.
2. **Say what to do or what happens.** How it works inside belongs in `docs/how-it-works.md`.
3. **Explain a thing once, where the choice is made.** That each list keeps its own ticks is
   said on Home, and nowhere else.
4. **Say what does not change only where people fear it:** delete, restore, install.
5. **One word per thing**, from the list below. A text that points at a button uses the exact
   word on the button.
6. **Cut words, never choices or warnings.** A shorter text may not hide that ticks can be
   lost, or that a list is incomplete.
7. **Buttons are a verb and at most two more words.** "Create master set", not "OK".
8. **Use the name**: "Untick all 40 cards in “Pikachu”?", not "in this set".

| Say | For | Not |
|---|---|---|
| tick, untick | saying you have a card | select, check, collect, mark |
| Tick all, Untick all | a whole list | Select all, Clear all |
| owned, missing | the two states | collected, needed, have, still need |
| set | what the maker released | expansion |
| master set | your list of a Pokémon, an illustrator or a theme | set, Pokémon list |
| binder | your list of cards chosen one by one | collection |
| list | any of the three | collection, checklist (that is the print) |
| Back up, Restore | the file with everything | export, import |
| version | normal, holo, reverse holo | print, variant, chip, tile |
| print | what a printer does: a checklist, card sheets | a version of a card |
| tap, click | on a touch screen, with a mouse | "click or tap": use `tapWord()` in `js/ui/dom.js` |

## Where things go

1. **Every control has one place.** A second way to the same thing is one too many.
2. **More (•••) is about the open list**, beside its name: what is in it, print, rename, tick, delete. What takes
   something away stands apart, at the bottom.
3. **The gear is about the whole app**: messages, backup, settings, credits. It is in the top
   bar, and More beside the name of the list: next to each other they look like two settings.
4. **Filters holds how cards are ordered, and what hides or shows them.** All, Missing and
   Owned stay in the row, and so does the button for the view (Stacked, Split). A menu with
   one line in it looks like a mistake: put that line elsewhere.
5. **What decides which cards a master set has is chosen when it is made**, in sight in the
   New master set window: languages and cameo cards, for example. It can be changed later.
6. **An option that is rarely changed takes no room above the cards.**
7. **The three lists have the same top**: name, one row of buttons, one quiet line with numbers,
   cards. A new button there needs a reason why it cannot be in a menu.
8. **A button that opens a choice shows what is chosen now**, and the menu explains each one.
9. **Back is at the top left**, on every page and in every window.
10. **Remember a choice where it was made.** An order chosen in one master set is for that one.

## Asking and telling

1. **Can it be undone? Then do it and offer Undo.** Ask first only before a whole list goes or
   everything is replaced. Undo goes when another page or list opens, so say "You can undo
   this right after", never for how long.
2. **A question names what goes and how much**, and its button says what it does: "Delete",
   not "OK".
3. **Use the app's own windows**: `ask` in `js/ui/ask.js`, never the browser's `alert()`,
   `confirm()` or `prompt()`. When something would be lost, Cancel has the focus.
4. **Never ask about something that cannot happen yet.** The question about cards in two lists
   waits until there is one.
5. **Nothing that is only an extra may push itself forward.** No reminders to turn on features.

## The three lists stay apart

A tick in Sets, in a master set or in a binder is never copied to another list, and the three
are never added up. A card may say where else it is, if the person wants that.

## Before you open a pull request

- Look at it at 375, 800 and 1280 pixels wide, and read every new line aloud. Is there a
  shorter one?
- Search the new texts for the words in the last column of the table.
- Use the keyboard: Tab reaches it, Enter works, Escape and the back button close it.
