(()=>{
  const match=location.hostname.match(/^([a-z0-9-]+)\.github\.io$/i);
  const bar=document.querySelector('.bottomLine');
  if(!match||!bar)return;
  const link=document.createElement('a');
  link.href='https://github.com/'+match[1];link.textContent='GitHub';
  link.target='_blank';link.rel='noopener';bar.prepend(link);
})();