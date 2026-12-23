'use strict';
function readPreference(key,fallback){try{return localStorage.getItem(key)||fallback;}catch{return fallback;}}
function savePreference(key,value){try{localStorage.setItem(key,value);}catch{}}
document.documentElement.dataset.theme=readPreference('pulse-theme','dark');
document.documentElement.classList.toggle('nav-hidden',readPreference('pulse-nav','shown')==='hidden');
