import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";

const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, "utf8"));
const pr = event.pull_request;
if (!pr) process.exit(0);
const re =
  /^(feat|fix|docs|test|refactor|chore|ci|build|perf|style|revert)(\([a-z0-9._/-]+\))?!?: .+$/;
const validate = (value) => {
  if (!re.test(value)) throw new Error("Conventional Commit invalide : " + value);
};
validate(pr.title);
const commits = execFileSync("git", ["log", "--format=%s", pr.base.sha + ".." + pr.head.sha], {
  encoding: "utf8",
})
  .trim()
  .split("\n")
  .filter(Boolean);
commits.forEach(validate);
console.log("Titre et " + commits.length + " commit(s) conformes.");
