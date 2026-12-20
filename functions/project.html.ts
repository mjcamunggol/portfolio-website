/**
 * `GET /project.html?slug=<slug>`: the same legacy redirect as `/project`
 * (API-09, SRS §5). A Function rather than a `_redirects` rule, because the
 * rule would have to carry the query string over.
 */
export { onRequest } from './project.ts';
