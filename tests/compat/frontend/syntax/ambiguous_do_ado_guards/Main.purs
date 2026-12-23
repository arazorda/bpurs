module Main where

import M (Id(..))
import M as M

data Box a = Box a

bind :: forall a b. Box a -> (a -> Box b) -> Box b
bind (Box x) f = f x

discard :: forall a b. Box a -> (a -> Box b) -> Box b
discard (Box x) f = f x

map :: forall a b. (a -> b) -> Box a -> Box b
map f (Box x) = Box (f x)

apply :: forall a b. Box (a -> b) -> Box a -> Box b
apply (Box f) (Box x) = Box (f x)

pair :: forall a b. a -> b -> { first :: a, second :: b }
pair a b = { first: a, second: b }

-- Ambiguous binder vs expression prefixes inside `do`
doAmbig :: Box (Box Int) -> Box Int
doAmbig b = do
  Box x <- b
  Box { first: y, second: _ } <- Box (Box (pair x 1))
  let z = y
  Box z
  Box z

-- Ambiguous binder vs expression prefixes inside `ado`
adoAmbig :: Box (Box Int) -> Box (Box Int) -> Box { first :: Int, second :: Int }
adoAmbig a b = ado
  Box x <- a
  Box y <- b
  in pair x y

-- Qualified `M.do` and `M.ado`
qualDo :: Id (Id Int) -> Id Int
qualDo n = M.do
  Id x <- n
  Id x
  Id x

qualAdo :: Id (Id Int) -> Id (Id Int) -> Id { first :: Int, second :: Int }
qualAdo a b = M.ado
  Id x <- a
  Id y <- b
  in pair x y

-- Ambiguous binder vs expression prefixes inside pattern guards
guardAmbig :: Box Int -> Boolean -> Int
guardAmbig b flag = case b of
  Box x
    | Box { first: y, second: _ } <- Box (pair x 0)
    , flag -> y
  Box x -> x
