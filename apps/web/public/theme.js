// Runs before the first paint, so the page does not flash in the other theme.
const theme = localStorage.getItem('taskflow.theme');
if (theme) document.documentElement.dataset.theme = theme;
