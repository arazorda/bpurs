module Ops
  ( Pair(..)
  , mkPair
  , type (<+>)
  , (<+>)
  ) where

data Pair a b = Pair a b

mkPair :: forall a b. a -> b -> Pair a b
mkPair = Pair

-- Same operator symbol `<+>` with DIFFERENT fixity/associativity in type vs value namespace!
infixr 4 type Pair as <+>
infixl 6 mkPair as <+>
