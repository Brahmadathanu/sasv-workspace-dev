// Regression: asynchronous Explorer searches must not steal keyboard focus by
// closing dialogs that are already closed. Execute the actual page functions.
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
const source = readFileSync(new URL("../public/shared/js/stock-purchase-explorer.js", import.meta.url), "utf8");
function extract(name) {
  const match = source.match(new RegExp("^function " + name + "\\(\\) \\{[\\s\\S]*?^\\}", "m"));
  assert.ok(match, name + " not found");
  return match[0];
}
function fixture() {
  let detailOpen=false, valueOpen=false, restored=0, aborted=0, backgroundChanges=0;
  const search={value:"",focus(){ctx.document.activeElement=this;}};
  const previous={isConnected:true,focus(){restored++;ctx.document.activeElement=this;}};
  const valueChip={focus(){restored++;ctx.document.activeElement=this;}};
  const ctx={
    document:{activeElement:search,removeEventListener(){},querySelector:()=>({removeAttribute(){backgroundChanges++;}})},
    modalOverlay:{classList:{contains:()=>detailOpen,remove(){detailOpen=false;}},contains:()=>false,setAttribute(){}},
    stockValueModal:{classList:{contains:()=>valueOpen,remove(){valueOpen=false;}},setAttribute(){}},
    stockValueChip:valueChip,detailRequest:{abort(){aborted++;}},
    _lastActiveElement:previous,_modalFocusable:[],_maintainFocus(){},_trapTabHandler(){},
    setBackgroundInert(){backgroundChanges++;},modalContent:{innerHTML:""},
  };
  runInNewContext(extract("closeDetailModal")+"\n"+extract("closeStockValueModal"),ctx);
  return {ctx,search,previous,counts:()=>({restored,aborted,backgroundChanges}),
    openDetail(){detailOpen=true;},openValue(){valueOpen=true;}};
}
test("search reload and repeated closed-modal cleanup preserve the input focus",()=>{
  const f=fixture();
  for(const word of ["F","Fi","Fire","Fire Wood"]){
    f.search.value=word;
    f.ctx.closeDetailModal();
    f.ctx.closeStockValueModal();
    assert.equal(f.ctx.document.activeElement,f.search);
    assert.equal(f.search.value,word);
  }
  assert.deepEqual(f.counts(),{restored:0,aborted:4,backgroundChanges:0});
});
test("an open detail dialog restores focus exactly once",()=>{
  const f=fixture(); f.openDetail(); f.ctx.closeDetailModal(); f.search.focus(); f.ctx.closeDetailModal();
  assert.equal(f.counts().restored,1);assert.equal(f.ctx.document.activeElement,f.search);
  assert.equal(f.ctx._lastActiveElement,null);
});
test("an open value dialog restores focus exactly once",()=>{
  const f=fixture(); f.openValue(); f.ctx.closeStockValueModal(); f.search.focus(); f.ctx.closeStockValueModal();
  assert.equal(f.counts().restored,1);assert.equal(f.ctx.document.activeElement,f.search);
});
test("disconnected prior focus is not restored",()=>{
  const f=fixture(); f.previous.isConnected=false; f.openDetail(); f.ctx.closeDetailModal();
  assert.equal(f.counts().restored,0);assert.equal(f.ctx._lastActiveElement,null);
});
