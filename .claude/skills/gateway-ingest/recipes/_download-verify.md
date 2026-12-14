# Verify a draft download recipe

The download recipes were written before any real download had been seen. Their file names and fields are expectations, marked **(unverified)**. Before the first push from a platform's download:

1. List the download's files (`find <dir> -type f | sort`) and open each file the recipe names, plus any file whose name suggests posts, connections, followers, groups or events.
2. Rewrite the recipe's **Files** table against what is actually there: real paths, real field names, and which capsule section each feeds. Remove **(unverified)** from what you confirmed and delete what doesn't exist.
3. Show the user the updated table and wait for their go-ahead.

Done when the recipe names only files and fields you have opened, and the user has approved it. Later runs skip this file once the recipe has no **(unverified)** left.
