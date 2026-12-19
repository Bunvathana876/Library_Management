try {
  var savedScheme = localStorage.getItem('color-scheme');
  if (savedScheme === 'dark' || savedScheme === 'light') {
    document.querySelector('meta[name="color-scheme"]').content = savedScheme;
  }
} catch (e) {}
