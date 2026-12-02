'use strict';
const form=document.getElementById('loginForm');
form.addEventListener('submit',async event=>{
 event.preventDefault();
 const button=document.getElementById('loginButton'),error=document.getElementById('loginError');
 error.hidden=true;button.disabled=true;button.textContent='Signing in…';
 try{
  const response=await fetch('/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:form.username.value.trim(),password:form.password.value})});
  const data=await response.json();
  if(!response.ok)throw new Error(data.error||'Unable to sign in.');
  window.location.assign('/app');
 }catch(ex){error.textContent=ex.message;error.hidden=false;button.disabled=false;button.textContent='Sign in →';}
});
