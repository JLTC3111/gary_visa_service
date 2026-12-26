/* Staff scope is known before the first stylesheet. Authenticated role later wins. */
(() => {
  document.documentElement.dataset.visaPortal = new URLSearchParams(location.search).get('area') === 'staff' ? 'staff' : 'customer';
})();
