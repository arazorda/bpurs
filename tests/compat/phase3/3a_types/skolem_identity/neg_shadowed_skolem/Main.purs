module Main where

-- Outer `a` and inner shadowed `a` have identical source names but distinct SkolemIds
badShadow :: forall a. a -> (forall a. a -> a)
badShadow outer = \_ -> outer
