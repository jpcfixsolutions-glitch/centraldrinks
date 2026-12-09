import {test} from 'node:test';
import assert from 'node:assert/strict';
import {menuDraft,menuChanges} from '../src/lib/menuDraft.js';
const product={nombre:'Limonada',categoria_id:1,precio_mesa:100,description:'Original',visible:1,featured:0,display_order:0,availability:'stock'};
test('borrador independiente y comparación semántica evita escrituras innecesarias',()=>{
  const draft=menuDraft(product);draft.description='Nueva';
  assert.equal(product.description,'Original');
  assert.deepEqual(menuChanges(product,draft),{commercial:{},metadata:{description:'Nueva'}});
  assert.deepEqual(menuChanges(product,{...menuDraft(product),precioMesa:'100.00',nombre:' Limonada '}),{commercial:{},metadata:{}});
});
test('campos comerciales y públicos separados y validados antes de guardar',()=>{
  const draft={...menuDraft(product),nombre:'Nueva limonada',precioMesa:'120.50',visible:false};
  assert.deepEqual(menuChanges(product,draft),{commercial:{nombre:'Nueva limonada',precioMesa:120.5},metadata:{visible:false}});
  for(const value of ['','-1','NaN'])assert.throws(()=>menuChanges(product,{...draft,precioMesa:value}));
});
