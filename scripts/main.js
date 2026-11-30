const detailsButton = document.querySelector('#details-button');
const details = document.querySelector('#project-details');

details.hidden = true;
detailsButton.hidden = false;
detailsButton.setAttribute('aria-expanded', 'false');

detailsButton.addEventListener('click', () => {
  details.hidden = !details.hidden;
  detailsButton.setAttribute('aria-expanded', String(!details.hidden));
  detailsButton.textContent = details.hidden ? 'Show details' : 'Hide details';
});
