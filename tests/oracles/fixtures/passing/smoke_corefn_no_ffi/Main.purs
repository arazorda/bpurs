module Main where

-- Intentionally has no Main.js file: verifies --codegen corefn,docs succeeds
-- without JS FFI, and purs-backend-es consumes the generated corefn.json.
foreign import opaque :: Int -> Int

data Pair a b = Pair a b

fst :: forall a b. Pair a b -> a
fst (Pair a _) = a

sample :: Pair Int String
sample = Pair 7 "corefn-ok"

answer :: Int
answer = fst sample
