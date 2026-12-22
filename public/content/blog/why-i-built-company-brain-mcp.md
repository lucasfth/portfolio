---
title: Why I built the Company Brain MCP
description: At EcoRay, we had a Company Brain but couldn't always find what was in it. I built an MCP server that unifies company and personal vault search with keyword and semantic search, so any assistant can reach across both.
keywords: [MCP, Company Brain, EcoRay, knowledge base, semantic search, Model Context Protocol, self-hosted, open source]
date: 2026-12-22
image: /figures/company-brain-mocha.png
imageDark: /figures/company-brain-mocha.png
imageLight: /figures/company-brain-latte.png
imageWidth: 1440
imageHeight: 1275
---
At EcoRay, we already had a Company Brain. We kept adding to it until it got big enough that even when we knew an answer was in there, we couldn’t always find it efficiently. We’d done the hard part of writing things down. Looking them up was supposed to be the easy part.

We also had personal vaults for employees. I wanted an assistant to be able to look up something in the company vault and pick up where I’d left off in my own notes. Those are two different jobs, but I didn’t want to have to switch tools depending on where the answer lived.

## Finding a note when you don’t know its title

Say you ask in English how many vacation days you can carry over. The policy is in Danish and the document is called *Ferieregler*. If you knew it was called that, you could just search for it. But a lot of the time, the only thing you know is the question.

Company Brain combines keyword search with semantic search. If you have an exact term, keyword search can use it. If you describe what you’re looking for in different words, or in a different language, semantic search can help find the relevant note. The assistant can then read the document instead of trying to answer from the search result alone.

## One connection, separate vaults

MCP, short for Model Context Protocol, is how an assistant calls those search and document tools. That gives different assistants the same way to look things up without us building a separate integration for each one.

There’s one shared company vault and one personal vault per employee. An assistant can search the company folders its user has access to, as well as that user’s own notes. A coworker’s assistant doesn’t get access to your personal vault just because it connects to the same server. Server admins can still read it, so “personal” here means separate from what you share with coworkers.

That’s what the filing cabinet in the illustration is meant to show: the same search terminal can reach different drawers depending on who’s using it.

Once an assistant can find a document, it’s useful if it can suggest a correction too. In a shared folder, you can give someone permission to propose changes without letting them edit directly. Someone with write access can accept the proposal, and the previous version stays available.

The reason I built it was simpler: I wanted the stuff we’d already taken the time to write down to be easier to find and use again.

[Company Brain is open source and self-hosted. The code and setup instructions are on GitHub.](https://github.com/lucasfth/company-brain)
