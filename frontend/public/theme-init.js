(function () {
  try {
    var t = window.localStorage.getItem('aau-cms-theme');
    if (t === 'dark' || t === 'light') {
      document.documentElement.dataset.theme = t;
      document.documentElement.classList.toggle('dark', t === 'dark');
    } else {
      document.documentElement.dataset.theme = 'light';
      document.documentElement.classList.remove('dark');
    }
  } catch (e) {
    document.documentElement.dataset.theme = 'light';
  }
})();
