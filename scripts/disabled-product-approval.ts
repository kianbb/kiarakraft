// Historical bulk writers cannot prove who reviewed the current revision.
// Stop before loading any database configuration or calling a provider.
console.error(
  'Direct product approval is disabled. Review the latest revision in Admin → Moderation.'
);
process.exit(1);
