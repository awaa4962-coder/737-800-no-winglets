export const el = id => document.getElementById(id);
export function pressed(category, value){
  document.querySelectorAll('button[data-'+category+']').forEach(b => b.setAttribute('aria-pressed',String(b.dataset[category] === value)));
}
export function isVisible(node){
  for(let item=node;item;item=item.parent)if(!item.visible)return false;
  return true;
}
