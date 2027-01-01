---
title: What I let an assistant change in Company Brain
description: "How Company Brain searches across languages, protects sealed folders, and lets an assistant suggest changes without publishing them."
keywords: [Company Brain, MCP, hybrid search, Dreamer, permissions, self-hosted]
date: 2027-01-01
imageDark: /figures/company-brain-permissions-dark.png
imageLight: /figures/company-brain-permissions-light.png
imageWidth: 2160
imageHeight: 1440
---
A personal note can contain a perfectly good rollback procedure and a paragraph about why someone is taking time off. Since both are in the same file, a model can correctly spot the useful part and still make the wrong decision about sharing the note.

In [the first Company Brain post](https://lucashanson.dk/blog/why-i-built-company-brain-mcp), I wrote about finding notes that were already there. Once an assistant can read those notes, there's a second problem: deciding what it should be allowed to suggest or change. That's what I've been working on since.

## Finding a note

Say someone searches for `faktura`, but the relevant runbook says `invoice`. Company Brain can look for the literal term and also search by meaning. Hybrid search combines the two ranked lists. A sealed finance note can be a better match than either result, and it still won't be returned to someone who can't read that folder. The server checks that; the model doesn't decide who gets to see a document.

I tried all three search modes on [five labelled queries and six made-up notes](https://github.com/lucasfth/company-brain/blob/v2027.0.0/docs/retrieval-eval.md). With a local multilingual embedding model, keyword search found 40% of the labelled results in the top three, averaged across queries. Vector search and hybrid both found 100%. Hybrid didn't rank the results any better than vector search on this set, and it was slower. Five queries aren't enough for me to say which mode will work best on a real vault.

## Sharing a personal note

Dreamer can look at an eligible personal note and suggest copying it into a shared folder. By default, it creates a proposal. Someone with permission to write to the destination can read the whole thing before accepting it. Company Brain keeps a revision history, so a change doesn't erase what was there before.

There's also a way to keep a note out of that decision entirely. Mark it `<!-- dreamer: private -->` and this version of the note won't go to the promotion model. Dreamer also skips notes that look like they contain credentials and notes too long for it to judge in full. I don't want it to approve the first part of a note and then copy an appendix it never saw.

In the [15-note Dreamer evaluation](https://github.com/lucasfth/company-brain/blob/v2027.0.0/docs/dreamer-eval.md), a local Qwen model made three proposals, all for notes that were meant to be shared. It also missed two useful notes, and the guards kept five notes away from the model. That tells me more than a demo where every suggestion looks right. The guards cover specific cases. They don't know whether a note is private just because it sounds like something a person wouldn't want to share.

## Seeing what happened

I added a web UI because I wanted somewhere to browse the folders and review proposals without going through an assistant. The graph shows how pages link to each other. It also shows recent activity: blue pulses are reads, green pulses are writes. The screenshot at the top is from the [public demo](https://lucasfth.github.io/company-brain/). The notes are made up and the activity there is simulated.

Company Brain is open source and self-hosted. The [demo](https://lucasfth.github.io/company-brain/) lets you switch between two example users and see how their access differs. The [v2027.0.0 release](https://github.com/lucasfth/company-brain/releases/tag/v2027.0.0) has the binaries and links to the source.
