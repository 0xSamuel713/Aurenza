// Test contracts, compiled on demand and deployed only to an ephemeral local chain.
const solc=require("../.build/wallet-tests/node_modules/solc");
const source=`// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;
contract Assets {
 uint8 public constant decimals=18;
 mapping(address=>uint) public balanceOf;
 mapping(address=>mapping(address=>uint)) public allowance;
 mapping(address=>mapping(address=>bool)) public isApprovedForAll;
 mapping(uint=>address) public ownerOf;
 constructor(){balanceOf[msg.sender]=100 ether;ownerOf[1]=msg.sender;}
 function transfer(address to,uint v) external returns(bool){
   balanceOf[msg.sender]-=v;balanceOf[to]+=v;return true;
 }
 function approve(address who,uint v) external returns(bool){allowance[msg.sender][who]=v;return true;}
 function setApprovalForAll(address who,bool ok) external {isApprovedForAll[msg.sender][who]=ok;}
 function safeTransferFrom(address from,address to,uint id) external {
   require(from==msg.sender&&ownerOf[id]==from);ownerOf[id]=to;
 }
}`;
const out=JSON.parse(solc.compile(JSON.stringify({language:"Solidity",sources:{"Assets.sol":{content:source}},
 settings:{outputSelection:{"*":{"*":["evm.bytecode.object"]}}}})));
process.stdout.write("0x"+out.contracts["Assets.sol"].Assets.evm.bytecode.object);
