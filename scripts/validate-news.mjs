import { loadArticles } from "./news.mjs";

try {
  const articles = loadArticles();
  console.log(`Validated ${articles.length} news ${articles.length === 1 ? "article" : "articles"}.`);
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
